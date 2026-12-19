import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { initializeMobilePlatform } from './lib/capacitor';
import './index.css';

async function mountApplication() {
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Root mount element #root not found');
  }

  // Must finish before AuthProvider mounts so refresh-token bootstrap uses Android Keystore on native builds.
  try {
    await initializeMobilePlatform();
  } catch {
    // Keep startup resilient if a native plugin throws unexpectedly.
  }

  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}

void mountApplication();
