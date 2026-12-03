import { AdminAuditLog } from '@/src/services/api/adminApi';

export type AuditTone = 'success' | 'warning' | 'error' | 'primary';

const ACTION_LABELS: Record<string, string> = {
  'shop.status.update': 'Shop status updated',
  'user.status.update': 'User status updated',
  'member.added': 'Member added',
  'member.registered': 'Member registered',
  'member.role.update': 'Member role changed',
  'member.status.update': 'Member status changed',
  'member.removed': 'Member removed',
};

function humanizeAction(action: string): string {
  return action
    .split(/[._]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** One-line human-readable summary of an audit entry, e.g. "Suspended shop". */
export function describeAuditAction(log: AdminAuditLog): string {
  const meta = (log.metadata ?? {}) as Record<string, unknown>;
  if (log.action === 'shop.status.update') {
    return meta.to === 'SUSPENDED' ? 'Suspended shop' : 'Reactivated shop';
  }
  if (log.action === 'user.status.update') {
    return meta.to === true ? 'Activated user' : 'Deactivated user';
  }
  if (log.action.startsWith('member.')) {
    const member = typeof meta.memberName === 'string' && meta.memberName ? meta.memberName : 'a member';
    const shop = typeof meta.shopName === 'string' && meta.shopName ? meta.shopName : 'a shop';
    switch (log.action) {
      case 'member.added':
        return `Added ${member} to ${shop}`;
      case 'member.role.update':
        return `Changed ${member}'s role in ${shop}`;
      case 'member.status.update':
        return `${meta.toActive === false ? 'Deactivated' : 'Activated'} ${member}'s membership`;
      case 'member.registered':
        return `Registered ${member} to ${shop}`;
      case 'member.removed':
        return `Removed ${member} from ${shop}`;
    }
  }
  return ACTION_LABELS[log.action] ?? humanizeAction(log.action);
}

/** Secondary detail line, e.g. the affected user's email or status change. */
export function describeAuditDetail(log: AdminAuditLog): string | null {
  const meta = (log.metadata ?? {}) as Record<string, unknown>;
  const parts: string[] = [];

  if (typeof meta.targetEmail === 'string' && meta.targetEmail) {
    parts.push(meta.targetEmail);
  }
  if (meta.from !== undefined && meta.to !== undefined) {
    const from = meta.from === true ? 'active' : meta.from === false ? 'inactive' : String(meta.from);
    const to = meta.to === true ? 'active' : meta.to === false ? 'inactive' : String(meta.to);
    parts.push(`${from} → ${to}`);
  }
  if (meta.fromRole !== undefined && meta.toRole !== undefined) {
    parts.push(`${String(meta.fromRole)} → ${String(meta.toRole)}`);
  }
  if (typeof meta.memberEmail === 'string' && meta.memberEmail) {
    parts.push(meta.memberEmail);
  }
  return parts.length ? parts.join('  •  ') : null;
}

/** Coarse resource label parsed from "shop:<id>" / "user:<id>" style resources. */
export function describeAuditResource(resource?: string | null): string | null {
  if (!resource) return null;
  const [kind] = resource.split(':');
  if (kind === 'shop') return 'Shop';
  if (kind === 'user') return 'User';
  return kind;
}

/** Tone used to color-code the action chip. */
export function auditActionTone(log: AdminAuditLog): AuditTone {
  const meta = (log.metadata ?? {}) as Record<string, unknown>;
  if (log.action === 'shop.status.update') {
    return meta.to === 'SUSPENDED' ? 'error' : 'success';
  }
  if (log.action === 'user.status.update') {
    return meta.to === true ? 'success' : 'error';
  }
  if (log.action === 'member.added' || log.action === 'member.registered' || log.action === 'member.role.update') return 'success';
  if (log.action === 'member.removed' || log.action === 'member.status.update') {
    return meta.toActive === false ? 'error' : 'warning';
  }
  return 'primary';
}

export function formatAuditTimestamp(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Compact relative-ish label for feeds, e.g. "Dec 3, 2:34 PM". */
export function formatAuditTimestampShort(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
