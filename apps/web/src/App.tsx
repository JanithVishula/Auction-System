import { Route, Routes } from 'react-router';
import { Layout } from './components/Layout.js';
import { SignedInOnly, SignedOutOnly } from './components/access.js';
import { AccountPage } from './pages/AccountPage.js';
import { EmailConfirmedPage } from './pages/EmailConfirmedPage.js';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage.js';
import { HomePage } from './pages/HomePage.js';
import { NotFoundPage } from './pages/NotFoundPage.js';
import { RegisterPage } from './pages/RegisterPage.js';
import { ResetPasswordPage } from './pages/ResetPasswordPage.js';
import { SignInPage } from './pages/SignInPage.js';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="email-confirmed" element={<EmailConfirmedPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route element={<SignedOutOnly />}>
          <Route path="register" element={<RegisterPage />} />
          <Route path="sign-in" element={<SignInPage />} />
        </Route>
        <Route element={<SignedInOnly />}>
          <Route path="account" element={<AccountPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
