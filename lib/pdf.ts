import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatElapsed, formatIst, formatIstDate } from './time';
import type { CaseManifest } from './types';
import {
  NATIONAL_HELPLINES,
  STATE_CONFIG,
  type StateCode,
} from './state-config';

const FOOTER = 'Prepared to assist compliance with BSA 2023 s.63. Admissibility is decided solely by the court.';
const ANCHOR_DISCLAIMER = 'Anchor times are entries in an external timestamp record kept on a third-party service. They are not issued by a notary or a trusted timestamping authority.';
const REPORT_CHUNK_LIMIT = 10;

// Source: https://www.ncrb.mha.gov.in/uploads/SankalanPortal/ScheduleBSA.html
const STATUTORY_PART_A = `CERTIFICATE
PART A
(To be filled by the Party)

I, _________  (Name), Son/daughter/spouse of  _______________       residing/employed at  _____________       do hereby solemnly affirm and sincerely state and submit as follows:—

I have produced electronic record/output of the digital record taken from the following device/digital record source (tick mark):—
Computer / Storage Media           DVR               Mobile
FlashDrive           CD/DVD          Server
Cloud           Other
Other: __________________                              
Make & Model:__________         Color:_____________
Serial Number:___________________
IMEI/UIN/UID/MAC/Cloud ID _____________                 (as applicable)
and any other relevant information, if any, about the device/digital record  _________________    (specify).
The digital device or the digital record source was under the lawful control for regularly creating, storing or processing information for the purposes of carrying out regular activities and during this period, the computer or the communication device was working properly and the relevant information was regularly fed into the computer during the ordinary course of business. If the computer/digital device at any point of time was not working properly or out of operation, then it has not affected the electronic/digital record or its accuracy. The digital device or the source of the digital record is:-
Owned           Maintained             Managed           Operated
by me (select as applicable).
I state that the HASH value/s of the electronic/digital record/s is _______________, obtained through the following algorithm:—
SHA1:
SHA256 :
MD5:
Other:______________________(Legally acceptable standard)
(Hash report to be enclosed with the certificate)

(Name and signature)
Date (DD/MM/YYYY):
Time (IST):___________hours (In 24 hours format)
Place:`;

function addBlankLine(doc: jsPDF, label: string, x: number, y: number, width: number): void {
  doc.setFont('helvetica', 'normal');
  doc.text(label, x, y);
  const labelWidth = doc.getTextWidth(label) + 2;
  doc.line(x + labelWidth, y + 0.6, x + width, y + 0.6);
}

function drawPartB(doc: jsPDF, startY: number): void {
  const left = 10;
  const width = 190;
  const lineGap = 11;
  let y = Math.max(startY, 151);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Expert', left, y);
  y += 11;

  addBlankLine(doc, 'Expert name:', left, y, width / 2 - 2);
  addBlankLine(doc, 'Designation:', left + width / 2, y, width / 2);
  y += lineGap;
  addBlankLine(doc, 'Qualification:', left, y, width);
  y += lineGap;
  addBlankLine(doc, 'Hash value:', left, y, width);
  y += lineGap;
  addBlankLine(doc, 'Hash algorithm:', left, y, width);
  y += lineGap;
  addBlankLine(doc, 'Device particulars:', left, y, width);
  y += lineGap;
  addBlankLine(doc, 'Hash method used:', left, y, width);
  y += lineGap;
  doc.text('Declaration:', left, y);
  y += 8;
  doc.line(left, y, left + width, y);
  y += 8;
  doc.line(left, y, left + width, y);
  y += 10;
  addBlankLine(doc, 'Signature:', left, y, width / 2 - 2);
  addBlankLine(doc, 'Date and place:', left + width / 2, y, width / 2);
}

function addReportPage(
  doc: jsPDF,
  manifest: CaseManifest,
  firstChunkIndex: number,
  finalReportPage: boolean,
): void {
  doc.addPage('a4', 'portrait');
  const pageWidth = doc.internal.pageSize.getWidth();
  const chunkBatch = manifest.chunks.slice(
    firstChunkIndex,
    firstChunkIndex + REPORT_CHUNK_LIMIT,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Hash Report (enclosure)', 10, 17);

  autoTable(doc, {
    startY: 23,
    margin: { left: 6, right: 6, top: 23, bottom: 8 },
    head: [[
      '#',
      'Time range (elapsed)',
      'Chunk SHA-256',
      'Chained SHA-256',
      'Anchored (Y/N + IST time)',
    ]],
    body: chunkBatch.map(chunk => [
      String(chunk.index + 1),
      `${formatElapsed(chunk.elapsed_ms_start)}-${formatElapsed(chunk.elapsed_ms_end)} elapsed`,
      chunk.chunk_hash,
      chunk.chained_hash,
      chunk.anchor.status === 'ANCHORED' && chunk.anchor.server_timestamp_ist
        ? `Y ${formatIst(chunk.anchor.server_timestamp_ist)} IST`
        : 'N',
    ]),
    theme: 'grid',
    styles: {
      font: 'courier',
      fontSize: 5,
      cellPadding: 0.5,
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: { font: 'helvetica', fontSize: 5, fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 7, halign: 'center' },
      1: { cellWidth: 33 },
      2: { cellWidth: 72 },
      3: { cellWidth: 72 },
      4: { cellWidth: 14 },
    },
    tableWidth: pageWidth - 12,
  });

  const tableEndY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 30;
  const disclaimerLines = doc.splitTextToSize(ANCHOR_DISCLAIMER, pageWidth - 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(disclaimerLines, 10, tableEndY + 6);

  if (finalReportPage) {
    const disclaimerHeight = disclaimerLines.length * 3.2;
    drawPartB(doc, tableEndY + disclaimerHeight + 10);
  }
}

export async function buildEvidencePdf(
  manifest: CaseManifest,
  state: StateCode,
  makeModel: string,
): Promise<Uint8Array> {
  const doc = new jsPDF({ compress: false, format: 'a4', orientation: 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const cover = STATE_CONFIG[state];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Cover sheet (template, not a court form)', 10, 16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(cover.courtHeaderLine1, pageWidth / 2, 34, { align: 'center' });
  doc.text(cover.courtHeaderLine2, pageWidth / 2, 43, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  addBlankLine(doc, 'Case/FIR No.:', 12, 63, 186);
  addBlankLine(doc, 'Petitioner/Complainant:', 12, 78, 186);
  addBlankLine(doc, 'Respondent/Accused:', 12, 93, 186);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const certificateTitle = 'ELECTRONIC EVIDENCE — CERTIFICATE UNDER SECTION 63(4)(c), BSA 2023';
  const titleLines = doc.splitTextToSize(certificateTitle, pageWidth - 24);
  doc.text(titleLines, pageWidth / 2, 117, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Local help reference', 12, 143);
  doc.setFont('helvetica', 'normal');
  let helpY = 152;
  for (const hotline of NATIONAL_HELPLINES) {
    doc.text(`${hotline.label}: ${hotline.value}`, 12, helpY);
    helpY += 7;
  }
  if (cover.cyberCellValue !== null) {
    const portalLines = doc.splitTextToSize(
      `${cover.cyberCellLabel}: ${cover.cyberCellValue}`,
      pageWidth - 24,
    );
    doc.text(portalLines, 12, helpY + 1);
  }

  doc.addPage('a4', 'portrait');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('To be filled by the Party', 10, 16);
  doc.setFontSize(9);
  doc.text('Part A', 10, 25);
  const gps = manifest.gps_start
    ? `${manifest.gps_start.lat}, ${manifest.gps_start.lon}`
    : 'Not captured';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Device Type: ${manifest.device.device_type}`, 10, 37);
  doc.text(`GPS Location: ${gps}`, 10, 47);
  doc.setFontSize(7);
  const notice = 'Date, time, GPS and device are reported by the recording device and are not independently verified.';
  doc.text(doc.splitTextToSize(notice, pageWidth - 20), 10, 57);
  if (manifest.capture_source === 'IMPORTED') {
    doc.text(
      'Imported from existing storage — integrity is proven since sealing, not original capture.',
      10,
      66,
    );
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.7);
  const completedPartA = STATUTORY_PART_A
    .replace('Make & Model:__________', `Make & Model:${makeModel}`)
    .replace(
      'I state that the HASH value/s of the electronic/digital record/s is _______________,',
      `I state that the HASH value/s of the electronic/digital record/s is ${manifest.final_file_hash},`,
    )
    .replace('SHA256 :', 'SHA256 : X')
    .replace('Date (DD/MM/YYYY):', `Date (DD/MM/YYYY): ${formatIstDate(manifest.start_timestamp)}`)
    .replace(
      'Time (IST):___________hours',
      `Time (IST): ${formatIst(manifest.start_timestamp)} hours`,
    );
  const statutoryLines = doc.splitTextToSize(completedPartA, pageWidth - 20);
  doc.text(statutoryLines, 10, manifest.capture_source === 'IMPORTED' ? 77 : 70, {
    lineHeightFactor: 1.1,
  });

  const reportPageCount = Math.max(1, Math.ceil(manifest.chunks.length / REPORT_CHUNK_LIMIT));
  for (let reportPage = 0; reportPage < reportPageCount; reportPage += 1) {
    addReportPage(
      doc,
      manifest,
      reportPage * REPORT_CHUNK_LIMIT,
      reportPage === reportPageCount - 1,
    );
  }

  for (let pageNumber = 1; pageNumber <= doc.getNumberOfPages(); pageNumber += 1) {
    doc.setPage(pageNumber);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.text(FOOTER, pageWidth / 2, 289, { align: 'center', maxWidth: pageWidth - 12 });
  }

  return new Uint8Array(doc.output('arraybuffer'));
}