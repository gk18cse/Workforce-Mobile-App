import { BrowserRouter } from 'react-router-dom';
import { NativeNotificationBridge } from '../components/layout/NativeNotificationBridge';
import { AppProviders } from './providers';
import { AppRoutes } from './router';

export function App() {
  return (
    <AppProviders>
      <BrowserRouter>
        <NativeNotificationBridge />
        <AppRoutes />
      </BrowserRouter>
    </AppProviders>
  );
}

export default App;
