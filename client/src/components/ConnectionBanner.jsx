import { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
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
    <div className="bg-amber-500/15 border-b border-amber-500/30 text-amber-300 px-4 py-2 text-xs flex items-center justify-between gap-3 z-50 backdrop-blur-sm transition-all">
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping flex-shrink-0" />
        <span className="font-semibold text-amber-200 flex-shrink-0">Connection Alert:</span>
        <span className="truncate text-amber-300/90">{message}</span>
      </div>

      <div className="flex items-center gap-2 flex-shrink-0">
        {dbDown && (<button
          onClick={handleManualRetry}
          disabled={dbState.retrying}
          className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-[11px] font-medium transition-colors disabled:opacity-50"
        >
          {dbState.retrying ? 'Checking...' : 'Retry'}
        </button>)}
        <button
          onClick={() => setDismissed(true)}
          className="text-amber-400 hover:text-amber-200 p-0.5 rounded"
          title="Dismiss banner"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
