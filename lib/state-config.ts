export type StateCode = 'DL' | 'MH' | 'KA' | 'MP';

export interface StateConfig {
  label: string;
  courtHeaderLine1: string;
  courtHeaderLine2: string;
  cyberCellLabel: string;
  cyberCellValue: string | null;
}

export const DEFAULT_STATE: StateCode = 'DL';

export const NATIONAL_HELPLINES = [
  { label: 'National Women Helpline', value: '181' },
  { label: 'Emergency', value: '112' },
  { label: 'National Cyber Crime Helpline', value: '1930' },
] as const;

export const STATE_CONFIG: Record<StateCode, StateConfig> = {
  DL: {
    label: 'Delhi',
    courtHeaderLine1: 'IN THE HIGH COURT OF DELHI',
    courtHeaderLine2: 'IN THE COURT OF ______, DELHI',
    cyberCellLabel: 'Delhi Cyber Crime Portal',
    // Source: https://delhi.gov.in/node/11506
    cyberCellValue: 'https://cybercrime.gov.in',
  },
  MH: {
    label: 'Maharashtra',
    courtHeaderLine1: 'IN THE HIGH COURT OF JUDICATURE AT BOMBAY',
    courtHeaderLine2: 'IN THE COURT OF ______, MAHARASHTRA',
    cyberCellLabel: 'Maharashtra Cyber Portal',
    // Source: https://mhcyber.gov.in/en/report-complaint
    cyberCellValue: 'https://mhcyber.gov.in/en/report-complaint',
  },
  KA: {
    label: 'Karnataka',
    courtHeaderLine1: 'IN THE HIGH COURT OF KARNATAKA',
    courtHeaderLine2: 'IN THE COURT OF ______, KARNATAKA',
    cyberCellLabel: 'Karnataka State Police Portal',
    // Source: https://ksp.karnataka.gov.in
    cyberCellValue: 'https://ksp.karnataka.gov.in',
  },
  MP: {
    label: 'Madhya Pradesh',
    courtHeaderLine1: 'IN THE HIGH COURT OF MADHYA PRADESH',
    courtHeaderLine2: 'IN THE COURT OF ______, MADHYA PRADESH',
    cyberCellLabel: 'MP Police Citizen Services',
    // Source: https://scrb.mppolice.gov.in/services.php
    cyberCellValue: 'https://scrb.mppolice.gov.in/services.php',
  },
};