import { installOffline, offlineText } from 'fresnel-engine/offline';

// A small line under the button says whether the game is stored.
const line = document.createElement('small');
document.getElementById('card')!.append(line);

// Only the built game has a worker that stores it.
if (import.meta.env.PROD)
  void installOffline({
    onChange: (status) => {
      line.textContent = offlineText(status);
      if (status.updateReady) line.textContent = 'New version: open again';
    },
  });
