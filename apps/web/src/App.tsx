import { Route, Routes } from 'react-router';
import { Layout } from './components/Layout.js';
import { SignedInOnly, SignedOutOnly } from './components/access.js';
import { AccountPage } from './pages/AccountPage.js';
import { AuctionPage } from './pages/AuctionPage.js';
import { BrowsePage } from './pages/BrowsePage.js';
import { EditAuctionPage } from './pages/EditAuctionPage.js';
import { EmailConfirmedPage } from './pages/EmailConfirmedPage.js';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage.js';
import { HomePage } from './pages/HomePage.js';
import { MyAuctionsPage } from './pages/MyAuctionsPage.js';
import { NewAuctionPage } from './pages/NewAuctionPage.js';
import { NotFoundPage } from './pages/NotFoundPage.js';
import { RegisterPage } from './pages/RegisterPage.js';
import { ResetPasswordPage } from './pages/ResetPasswordPage.js';
import { ReviewAuctionPage } from './pages/ReviewAuctionPage.js';
import { SignInPage } from './pages/SignInPage.js';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="auctions" element={<BrowsePage />} />
        <Route path="auctions/:id" element={<AuctionPage />} />
        <Route path="email-confirmed" element={<EmailConfirmedPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route element={<SignedOutOnly />}>
          <Route path="register" element={<RegisterPage />} />
          <Route path="sign-in" element={<SignInPage />} />
        </Route>
        <Route element={<SignedInOnly />}>
          <Route path="account" element={<AccountPage />} />
          <Route path="my-auctions" element={<MyAuctionsPage />} />
          <Route path="my-auctions/new" element={<NewAuctionPage />} />
          <Route path="my-auctions/:id" element={<EditAuctionPage />} />
          <Route path="my-auctions/:id/review" element={<ReviewAuctionPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
