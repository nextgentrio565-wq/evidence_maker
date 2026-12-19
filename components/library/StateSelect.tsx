'use client';

import {
  DEFAULT_STATE,
  STATE_CONFIG,
  type StateCode,
} from '../../lib/state-config';

const STATE_CODES: readonly StateCode[] = ['DL', 'MH', 'KA', 'MP'];

interface StateSelectProps {
  state: StateCode;
  makeModel: string;
  onStateChange: (state: StateCode) => void;
  onMakeModelChange: (makeModel: string) => void;
}

export default function StateSelect({
  state = DEFAULT_STATE,
  makeModel,
  onStateChange,
  onMakeModelChange,
}: StateSelectProps) {
  return (
    <div>
      <label>
        State cover sheet{' '}
        <select
          value={state}
          onChange={event => onStateChange(event.target.value as StateCode)}
          style={{ minHeight: 48 }}
        >
          {STATE_CODES.map(code => (
            <option key={code} value={code}>{STATE_CONFIG[code].label}</option>
          ))}
        </select>
      </label>
      <label style={{ display: 'block', marginTop: 8 }}>
        Make/Model{' '}
        <input
          type="text"
          value={makeModel}
          onChange={event => onMakeModelChange(event.target.value)}
          style={{ minHeight: 48 }}
        />
      </label>
    </div>
  );
}