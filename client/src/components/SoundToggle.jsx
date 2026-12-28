import { useState } from 'react';
import { isSoundEnabled, setSoundEnabled } from '../utils/sounds';
import Icon from './Icon';

export default function SoundToggle() {
  const [on, setOn] = useState(() => isSoundEnabled());
  return (
    <button
      type="button"
      onClick={() => {
        setOn(!on);
        setSoundEnabled(!on);
      }}
      aria-pressed={on}
      title={on ? 'Mute chat sound effects' : 'Enable chat sound effects'}
      className="inline-flex items-center justify-center w-8 h-8 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors duration-state-change cursor-pointer"
    >
      <Icon name={on ? 'volume' : 'volume-off'} className="w-[18px] h-[18px]" />
    </button>
  );
}
