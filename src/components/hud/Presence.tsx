import { Users } from '@phosphor-icons/react';
import { usePresence } from '../../hooks/usePresence';

export function Presence() {
  const state = usePresence();
  const snapshot = state.snapshot;
  return (
    <div className="mt-5 min-h-12 max-w-xs text-sm text-zinc-300">
      <p className="flex items-center gap-2">
        <Users size={16} aria-hidden />
        <span className="tnum">{snapshot
          ? snapshot.mode === 'companions'
            ? `${snapshot.total.toLocaleString()} here with you`
            : `${snapshot.real.toLocaleString()} ${snapshot.real === 1 ? 'person' : 'people'} here now`
          : state.status === 'loading' ? 'Joining the room…' : 'Live count unavailable'}</span>
      </p>
      <p className="mt-1 pl-6 text-xs leading-relaxed text-zinc-400">
        {snapshot?.mode === 'companions'
          ? `${snapshot.real} live ${snapshot.real === 1 ? 'visitor' : 'visitors'} · ${snapshot.virtual} virtual companions`
          : snapshot ? 'Recent visitors, including you'
          : state.status === 'unavailable' ? 'The timer keeps running. Reconnecting…' : '\u00a0'}
      </p>
    </div>
  );
}
