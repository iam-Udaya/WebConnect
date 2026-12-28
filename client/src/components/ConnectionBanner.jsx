import { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import Icon from './Icon';
import { getSocketStatus, onSocketStatus } from '../socket';

/** True once the live (socket) connection has been down for a few seconds. */
function useSocketDown(delayMs = 4000) {
  const [down, setDown] = useState(false);
  useEffect(() => {
    let timer;
    const apply = (status) => {
      clearTimeout(timer);
      if (status === 'reconnecting') timer = setTimeout(() => setDown(true), delayMs);
      else setDown(false);
    };
    apply(getSocketStatus());
    const off = onSocketStatus(apply);
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [delayMs]);
  return down;
}

export default function ConnectionBanner() {
  const [dbState, setDbState] = useState({
    checked: false,
    online: true,
    message: '',
    retrying: false,
  });
  const [dismissed, setDismissed] = useState(false);
  const socketDown = useSocketDown();

  const checkHealth = useCallback(async () => {
    try {
      const { data } = await api.get('/health', { timeout: 4000 });
      if (data?.database?.connected) {
        setDbState({
          checked: true,
          online: true,
          message: '',
          retrying: false,
        });
        setDismissed(false);
      } else {
        setDbState({
          checked: true,
          online: false,
          message: data?.database?.error
            ? `Database unreachable (${data.database.error}). Server is retrying...`
            : 'Database offline. Features requiring persistence may be limited.',
          retrying: false,
        });
      }
    } catch {
      setDbState({
        checked: true,
        online: false,
        message: 'Backend server or database is unreachable.',
        retrying: false,
      });
    }
  }, []);

  useEffect(() => {
    checkHealth();
    const interval = setInterval(checkHealth, 15000);
    return () => clearInterval(interval);
  }, [checkHealth]);

  const handleManualRetry = async () => {
    setDbState((prev) => ({ ...prev, retrying: true }));
    await checkHealth();
  };

  const dbDown = dbState.checked && !dbState.online;
  if ((!dbDown && !socketDown) || dismissed) {
    return null;
  }
  const message = dbDown ? dbState.message : 'Live connection lost. Reconnecting… new messages may be delayed.';

  return (
    <div role="status" className="relative z-50 bg-warning-container/95 border-b border-warning/40 text-on-warning-container px-gutter-lg md:px-gutter-xl py-1.5 text-body-sm flex items-center justify-between gap-gutter-md">
      <div className="flex items-center gap-gutter-sm min-w-0">
        <Icon name={dbDown ? 'alert-triangle' : 'wifi-off'} className="w-4 h-4 text-warning" />
        <span className="truncate">{message}</span>
      </div>
      <div className="flex items-center gap-gutter-sm shrink-0">
        {dbDown && (
          <button
            type="button"
            onClick={handleManualRetry}
            disabled={dbState.retrying}
            className="px-gutter-sm py-0.5 rounded-sm border border-warning/50 text-label-md hover:bg-warning/15 disabled:opacity-50 cursor-pointer"
          >
            {dbState.retrying ? 'Checking…' : 'Retry'}
          </button>
        )}
        <button type="button" onClick={() => setDismissed(true)} className="opacity-80 hover:opacity-100 cursor-pointer" title="Dismiss" aria-label="Dismiss connection notice">
          <Icon name="x" className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
