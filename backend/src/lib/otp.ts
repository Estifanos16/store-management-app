import { randomInt } from 'crypto';
import * as argon2 from 'argon2';
import { prisma } from './prisma.js';
import { env } from '../config/env.js';

type OtpType = 'EMAIL' | 'PHONE';

const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const COOLDOWN_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;
const RATE_WINDOW_MS = 15 * 60 * 1000;

// In-memory sliding-window rate limiter for OTP request/confirm endpoints.
const requestLog = new Map<string, number[]>();

function rateLimited(key: string): boolean {
  const now = Date.now();
  const hits = (requestLog.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  hits.push(now);
  requestLog.set(key, hits);
  return hits.length > MAX_REQUESTS_PER_WINDOW;
}

export async function deliverOtp(type: OtpType, destination: string, code: string): Promise<void> {
  const mode = env.OTP_DELIVERY_MODE;
  if (env.NODE_ENV === 'production' && mode === 'console') {
    throw new Error('Console OTP delivery is disabled in production');
  }
  if (mode !== 'console') {
    throw new Error(`Unsupported OTP delivery mode: ${mode}`);
  }
  if (env.NODE_ENV !== 'production') {
    console.log(
      `\n[DEV OTP DELIVERY]\nType: ${type}\nDestination: ${destination}\nOTP: ${code}\nExpires: 5 minutes\n`,
    );
  }
}

export function _resetOtpRateLimits(): void {
  requestLog.clear();
}

function generateCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export async function requestOtp(userId: string, type: OtpType, destination: string): Promise<void> {
  if (rateLimited(`req:${userId}:${type}`)) {
    throw new Error('Too many requests. Please try again later.');
  }

  const existing = await prisma.verificationCode.findFirst({
    where: { userId, type, usedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (existing && existing.createdAt.getTime() > Date.now() - COOLDOWN_MS) {
    throw new Error('Please wait before requesting a new code.');
  }

  const code = generateCode();
  const codeHash = await argon2.hash(code);

  await prisma.$transaction(async (tx: any) => {
    await tx.verificationCode.updateMany({
      where: { userId, type, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.verificationCode.create({
      data: {
        userId,
        type,
        destination,
        codeHash,
        expiresAt: new Date(Date.now() + OTP_TTL_MS),
      },
    });
  });

  await deliverOtp(type, destination, code);
}

export async function confirmOtp(
  userId: string,
  type: OtpType,
  code: string,
  currentDestination: string | null,
): Promise<void> {
  if (rateLimited(`cfm:${userId}:${type}`)) {
    throw new Error('Too many attempts. Please try again later.');
  }
  if (!/^\d{6}$/.test(code)) {
    throw new Error('Invalid code format.');
  }

  const record = await prisma.verificationCode.findFirst({
    where: { userId, type, usedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!record || record.expiresAt.getTime() < Date.now()) {
    throw new Error('Code has expired. Please request a new one.');
  }
  if (record.attemptCount >= MAX_ATTEMPTS) {
    throw new Error('Too many incorrect attempts. Please request a new code.');
  }
  if (record.destination !== (currentDestination ?? '')) {
    await prisma.verificationCode.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });
    throw new Error('Contact information changed. Please request a new code.');
  }

  const valid = await argon2.verify(record.codeHash, code).catch(() => false);
  if (!valid) {
    const updated = await prisma.verificationCode.update({
      where: { id: record.id },
      data: { attemptCount: { increment: 1 } },
    });
    if (updated.attemptCount >= MAX_ATTEMPTS) {
      await prisma.verificationCode.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      });
      throw new Error('Too many incorrect attempts. Please request a new code.');
    }
    throw new Error('Incorrect code.');
  }

  // Atomically mark used — only one concurrent confirm can succeed.
  const consumed = await prisma.verificationCode.updateMany({
    where: { id: record.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (consumed.count === 0) {
    throw new Error('Code has already been used.');
  }
}
