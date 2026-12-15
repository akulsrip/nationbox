import { updateSettings, useSettings } from '../settings';
import { sounds } from '../sound';
import { resetHelp } from '../help/store';

/** Auto-pause and sound controls, shared by the new-game screen and the top bar. */
export function SettingsFields() {
  const s = useSettings();
  return (
    <div className="settings-fields" data-testid="settings-fields">
      <label title="When the clock stops by itself">
        Auto-pause
        <select
          value={s.autoPause}
          onChange={(e) => updateSettings({ autoPause: e.target.value as typeof s.autoPause })}
          data-testid="autopause"
        >
          <option value="major">Major events</option>
          <option value="all">All messages</option>
          <option value="off">Never</option>
        </select>
      </label>
      <label title="Tips, the first-steps list and advice from your chief of staff">
        Helper
        <input
          type="checkbox"
          checked={s.helper}
          onChange={(e) => updateSettings({ helper: e.target.checked })}
          data-testid="helper-toggle"
        />
      </label>
      <button type="button" onClick={resetHelp} data-testid="reset-tips">
        Reset tips
      </button>
      <label>
        Sound
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={s.volume}
          onChange={(e) => updateSettings({ volume: Number(e.target.value) })}
          onMouseUp={() => sounds.chime()}
          data-testid="volume"
        />
      </label>
      <label>
        Mute
        <input
          type="checkbox"
          checked={s.muted}
          onChange={(e) => updateSettings({ muted: e.target.checked })}
          data-testid="mute"
        />
      </label>
    </div>
  );
}
