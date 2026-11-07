import * as Print from 'expo-print';
import { Platform } from 'react-native';
import QRCode from 'qrcode';

import { LabelData, ReceiptData, PrintOptions } from './types';

/**
 * Format price in Ethiopian Birr (ETB)
 */
export const formatPrice = (price: number): string => {
  return `ETB ${price.toFixed(2)}`;
};

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const QR_QUIET_ZONE_MODULES = 4;

/**
 * Render a QR code payload as an inline SVG element for print HTML.
 * Generated locally with the `qrcode` core library — no network calls and
 * no third-party QR service sees the payload.
 */
const qrPayloadToSvg = (payload: string, widthMm: number): string => {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const { size, data } = qr.modules;
  const total = size + QR_QUIET_ZONE_MODULES * 2;

  let path = '';
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (data[row * size + col]) {
        path += `M${col + QR_QUIET_ZONE_MODULES} ${row + QR_QUIET_ZONE_MODULES}h1v1h-1z`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${widthMm}mm" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path fill="#000000" d="${path}"/></svg>`;
};

const LABEL_WIDTH_MM = 63;
const LABEL_HEIGHT_MM = 40;
const LABEL_QR_SIZE_MM = 24;
const LABEL_COLUMNS = 3;

/**
 * Generate HTML for a single QR label sticker.
 * Sized in millimetres so the output aligns with standard A4 sticker sheets
 * (3 columns x 7 rows of ~63 x 40 mm labels).
 */
const generateLabelHTML = (label: LabelData): string => {
  const qrSvg = qrPayloadToSvg(label.qrCode, LABEL_QR_SIZE_MM);
  const name = escapeHtml(label.name);
  const category = escapeHtml(label.category || 'PRODUCT');
  const id = escapeHtml(label.id);
  const serialNumber = label.serialNumber ? escapeHtml(label.serialNumber) : '';

  return `
    <div style="
      width: ${LABEL_WIDTH_MM}mm;
      height: ${LABEL_HEIGHT_MM}mm;
      border: 0.3mm solid #CBD5E1;
      border-radius: 1.5mm;
      padding: 2mm;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      background: white;
      font-family: Arial, sans-serif;
      overflow: hidden;
      page-break-inside: avoid;
    ">
      <div style="width: 100%; text-align: center;">
        <div style="
          font-size: 7pt;
          color: #64748B;
          font-weight: 600;
          letter-spacing: 0.3pt;
          text-transform: uppercase;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        ">${category}</div>
        <div style="
          font-size: 9pt;
          color: #0F172A;
          font-weight: 700;
          line-height: 1.15;
          max-height: 10mm;
          overflow: hidden;
        ">${name}</div>
      </div>

      <div style="line-height: 0;">${qrSvg}</div>

      <div style="width: 100%; text-align: center;">
        <div style="
          font-size: 10pt;
          color: #0F766E;
          font-weight: 700;
        ">${formatPrice(label.price)}</div>
        <div style="
          font-size: 6pt;
          color: #64748B;
          font-family: monospace;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        ">ID: ${id}</div>
        ${serialNumber ? `
          <div style="
            font-size: 6pt;
            color: #64748B;
            font-family: monospace;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          ">QR: ${serialNumber}</div>
        ` : ''}
      </div>
    </div>
  `;
};

/**
 * Generate HTML for a sheet of QR labels (multiple labels per page)
 */
const generateLabelSheetHTML = (labels: LabelData[]): string => {
  const labelsHTML = labels.map(label => generateLabelHTML(label)).join('');

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>QR Labels</title>
      <style>
        @page {
          size: A4;
          margin: 8mm;
        }
        body {
          margin: 0;
          padding: 0;
          font-family: Arial, sans-serif;
        }
        .sheet {
          display: grid;
          grid-template-columns: repeat(${LABEL_COLUMNS}, ${LABEL_WIDTH_MM}mm);
          gap: 4mm;
          justify-content: center;
        }
        @media print {
          .sheet {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      </style>
    </head>
    <body>
      <div class="sheet">
        ${labelsHTML}
      </div>
    </body>
    </html>
  `;
};

/**
 * Generate HTML for a transaction receipt
 */
const generateReceiptHTML = (receipt: ReceiptData): string => {
  const itemsHTML = receipt.items.map(item => `
    <tr style="border-bottom: 1px solid #E2E8F0;">
      <td style="padding: 6px 0; font-size: 11px; color: #0F172A;">
        ${escapeHtml(item.name)} x${item.quantity}
      </td>
      <td style="padding: 6px 0; font-size: 11px; color: #0F172A; text-align: right;">
        ${formatPrice(item.total)}
      </td>
    </tr>
  `).join('');

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Receipt</title>
      <style>
        @page {
          size: 58mm auto;
          margin: 5mm;
        }
        body {
          margin: 0;
          padding: 0;
          font-family: 'Courier New', monospace;
          background: white;
        }
        .receipt {
          width: 58mm;
          margin: 0 auto;
          padding: 8px;
        }
        .header {
          text-align: center;
          border-bottom: 2px solid #0F766E;
          padding-bottom: 8px;
          margin-bottom: 8px;
        }
        .shop-name {
          font-size: 14px;
          font-weight: bold;
          color: #0F766E;
          margin-bottom: 4px;
          line-height: 1.2;
        }
        .shop-info {
          font-size: 10px;
          color: #64748B;
          margin-bottom: 2px;
          line-height: 1.2;
        }
        .receipt-number {
          font-size: 10px;
          text-align: center;
          margin: 8px 0;
          color: #0F172A;
          line-height: 1.3;
        }
        .table {
          width: 100%;
          border-collapse: collapse;
          margin: 8px 0;
        }
        .summary {
          border-top: 2px dashed #E2E8F0;
          padding-top: 8px;
          margin-top: 8px;
        }
        .summary-row {
          display: flex;
          justify-content: space-between;
          font-size: 11px;
          margin-bottom: 4px;
          color: #0F172A;
          line-height: 1.3;
        }
        .total-row {
          font-size: 13px;
          font-weight: bold;
          color: #0F766E;
          border-top: 2px solid #0F766E;
          padding-top: 6px;
          margin-top: 6px;
        }
        .footer {
          text-align: center;
          margin-top: 12px;
          padding-top: 8px;
          border-top: 1px solid #E2E8F0;
        }
        .footer-text {
          font-size: 9px;
          color: #64748B;
          line-height: 1.3;
        }
        @media print {
          body {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      </style>
    </head>
    <body>
      <div class="receipt">
        <div class="header">
          <div class="shop-name">${escapeHtml(receipt.shopName)}</div>
          ${receipt.shopAddress ? `<div class="shop-info">${escapeHtml(receipt.shopAddress)}</div>` : ''}
          ${receipt.shopPhone ? `<div class="shop-info">Tel: ${escapeHtml(receipt.shopPhone)}</div>` : ''}
        </div>
        
        <div class="receipt-number">
          Receipt #: ${escapeHtml(receipt.receiptNumber)}<br/>
          Date: ${new Date(receipt.date).toLocaleString()}
        </div>
        
        <table class="table">
          ${itemsHTML}
        </table>
        
        <div class="summary">
          <div class="summary-row">
            <span>Subtotal:</span>
            <span>${formatPrice(receipt.subtotal)}</span>
          </div>
          <div class="summary-row">
            <span>Tax (8%):</span>
            <span>${formatPrice(receipt.tax)}</span>
          </div>
          <div class="summary-row total-row">
            <span>TOTAL:</span>
            <span>${formatPrice(receipt.total)}</span>
          </div>
          <div class="summary-row" style="margin-top: 6px;">
            <span>Payment:</span>
            <span>${escapeHtml(receipt.paymentMethod)}</span>
          </div>
        </div>
        
        <div class="footer">
          <div class="footer-text">Thank you for your purchase!</div>
          <div class="footer-text">${new Date().getFullYear()} ${escapeHtml(receipt.shopName)}</div>
        </div>
      </div>
    </body>
    </html>
  `;
};

/**
 * Print QR labels
 */
export const printLabels = async (
  labels: LabelData[],
  options?: PrintOptions
): Promise<void> => {
  try {
    const html = generateLabelSheetHTML(labels);
    
    await Print.printAsync({
      html,
      printerUrl: options?.printerUrl,
      orientation: options?.orientation || 'portrait',
    });
    
    // On mobile, this will show the print dialog
    // On web, it will trigger the browser print
    console.log('Print initiated');
  } catch (error) {
    console.error('Print error:', error);
    throw new Error('Failed to print labels');
  }
};

/**
 * Print receipt
 */
export const printReceipt = async (
  receipt: ReceiptData,
  options?: PrintOptions
): Promise<void> => {
  try {
    const html = generateReceiptHTML(receipt);
    
    await Print.printAsync({
      html,
      printerUrl: options?.printerUrl,
      orientation: options?.orientation || 'portrait',
    });
    
    console.log('Print initiated');
  } catch (error) {
    console.error('Print error:', error);
    throw new Error('Failed to print receipt');
  }
};

/**
 * Generate and preview PDF for labels (saves to file)
 */
export const generateLabelPDF = async (
  labels: LabelData[]
): Promise<string> => {
  try {
    const html = generateLabelSheetHTML(labels);
    const result = await Print.printToFileAsync({ html });
    return result.uri;
  } catch (error) {
    console.error('PDF generation error:', error);
    throw new Error('Failed to generate label PDF');
  }
};

/**
 * Generate and preview PDF for receipt (saves to file)
 */
export const generateReceiptPDF = async (
  receipt: ReceiptData
): Promise<string> => {
  try {
    const html = generateReceiptHTML(receipt);
    const result = await Print.printToFileAsync({ html });
    return result.uri;
  } catch (error) {
    console.error('PDF generation error:', error);
    throw new Error('Failed to generate receipt PDF');
  }
};

/**
 * Share/print PDF file
 */
export const sharePDF = async (uri: string): Promise<void> => {
  try {
    if (Platform.OS === 'web') {
      // On web, download the file
      const link = document.createElement('a');
      link.href = uri;
      link.download = 'document.pdf';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      // On mobile, just return the URI - the caller can handle sharing
      console.log('PDF generated at:', uri);
      // Note: Without expo-sharing, users can use the file directly
      // or implement custom sharing logic
    }
  } catch (error) {
    console.error('Share error:', error);
    throw new Error('Failed to share PDF');
  }
};
