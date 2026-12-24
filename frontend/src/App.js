import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { AuthProvider, useAuth } from './utils/AuthContext';
import Layout from './components/layout/Layout';
import Landing from './pages/Landing';
import Product from './pages/Product';
import Contact from './pages/Contact';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import Refund from './pages/Refund';
import Blog from './pages/Blog';
import BlogPost from './pages/BlogPost';
import Login from './pages/Login';
import Signup from './pages/Signup';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import Payment from './pages/Payment';
import Dashboard from './pages/Dashboard';
import Upload from './pages/Upload';
import Orders from './pages/Orders';
import SKUPricing from './pages/SKUPricing';
import SupplierOrders from './pages/SupplierOrders';
import ShoppixOrders from './pages/ShoppixOrders';
import ImageTools from './pages/ImageTools';
import Profile from './pages/Profile';
import AdminPanel from './pages/AdminPanel';
import LabelDuplicateChecker from './pages/LabelDuplicateChecker';
// Pulls in pdf-lib, so it is split out of the main bundle.
const LabelEditor = lazy(() => import('./pages/LabelEditor'));
// Carries two long prompt templates, so it is split out too.
const ProductImages = lazy(() => import('./pages/ProductImages'));
const BedsheetImages = lazy(() => import('./pages/BedsheetImages'));
const CushionImages = lazy(() => import('./pages/CushionImages'));
// The brief form, the prompt builder and the saved-ads gallery, none of which
// anyone outside Ad Studio needs.
const AdStudio = lazy(() => import('./pages/AdStudio'));
const ScanLabel = lazy(() => import('./pages/ScanLabel'));
// Only Amazon sellers open this one, so it stays out of the main bundle.
const AmazonShipping = lazy(() => import('./pages/AmazonShipping'));
const SkuLabels = lazy(() => import('./pages/SkuLabels'));
// What a scanned stock sticker opens. Loaded on its own: whoever scanned it
// is on a phone in a stockroom and wants one picture, not the whole app.
const ProductQr = lazy(() => import('./pages/ProductQr'));

function FullScreenLoader() {
  return (
    <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <img src="/logo-icon.svg" alt="Profx" width={64} height={64} />
    </div>
  );
}

function PublicRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (user) {
    if (user.isAdmin) return <Navigate to="/admin" replace />;
    if (!user.isActive) return <Navigate to="/payment" replace />;
    return <Navigate to="/app" replace />;
  }
  return children;
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.isActive && !user.isAdmin) return <Navigate to="/payment" replace />;
  return <Layout>{children}</Layout>;
}

function AdminRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.isAdmin) return <Navigate to="/app" replace />;
  return <Layout>{children}</Layout>;
}

function PaymentRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.isAdmin) return <Navigate to="/admin" replace />;
  if (user.isActive) return <Navigate to="/app" replace />;
  return children;
}

export default function App() {
  return (
    <HelmetProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
          <Route path="/"        element={<PublicRoute><Landing /></PublicRoute>} />
          <Route path="/product" element={<Product />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms"   element={<Terms />} />
          <Route path="/refund"  element={<Refund />} />
          <Route path="/blog"        element={<Blog />} />
          <Route path="/blog/:slug"  element={<BlogPost />} />
          {/* Public by design: scanned off a sticker by someone with no account. */}
          <Route path="/p/:code" element={<Suspense fallback={<FullScreenLoader />}><ProductQr /></Suspense>} />
          <Route path="/login"   element={<PublicRoute><Login /></PublicRoute>} />
          <Route path="/signup"  element={<PublicRoute><Signup /></PublicRoute>} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password"  element={<ResetPassword />} />
          <Route path="/payment" element={<PaymentRoute><Payment /></PaymentRoute>} />

          <Route path="/app"           element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/app/upload"    element={<ProtectedRoute><Upload /></ProtectedRoute>} />
          <Route path="/app/orders"    element={<ProtectedRoute><Orders /></ProtectedRoute>} />
          <Route path="/app/sku"       element={<ProtectedRoute><SKUPricing /></ProtectedRoute>} />
          <Route path="/app/supplier-orders" element={<ProtectedRoute><SupplierOrders /></ProtectedRoute>} />
          <Route path="/app/shoppix-order" element={<ProtectedRoute><ShoppixOrders /></ProtectedRoute>} />
          <Route path="/app/image-tools" element={<ProtectedRoute><ImageTools /></ProtectedRoute>} />
          <Route path="/app/label-editor" element={<ProtectedRoute><Suspense fallback={<FullScreenLoader />}><LabelEditor /></Suspense></ProtectedRoute>} />
          <Route path="/app/product-images" element={<ProtectedRoute><Suspense fallback={<FullScreenLoader />}><ProductImages /></Suspense></ProtectedRoute>} />
          <Route path="/app/bedsheet-images" element={<ProtectedRoute><Suspense fallback={<FullScreenLoader />}><BedsheetImages /></Suspense></ProtectedRoute>} />
          <Route path="/app/cushion-images" element={<ProtectedRoute><Suspense fallback={<FullScreenLoader />}><CushionImages /></Suspense></ProtectedRoute>} />
          <Route path="/app/ad-studio" element={<ProtectedRoute><Suspense fallback={<FullScreenLoader />}><AdStudio /></Suspense></ProtectedRoute>} />
          <Route path="/app/scan" element={<ProtectedRoute><Suspense fallback={<FullScreenLoader />}><ScanLabel /></Suspense></ProtectedRoute>} />
          <Route path="/app/amazon-shipping" element={<ProtectedRoute><Suspense fallback={<FullScreenLoader />}><AmazonShipping /></Suspense></ProtectedRoute>} />
          <Route path="/app/sku-labels" element={<ProtectedRoute><Suspense fallback={<FullScreenLoader />}><SkuLabels /></Suspense></ProtectedRoute>} />
          <Route path="/app/profile"   element={<ProtectedRoute><Profile /></ProtectedRoute>} />

          <Route path="/admin" element={<AdminRoute><AdminPanel /></AdminRoute>} />

          <Route path="/app/labels" element={<ProtectedRoute><LabelDuplicateChecker /></ProtectedRoute>} />

          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </HelmetProvider>
  );
}
