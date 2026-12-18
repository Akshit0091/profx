import React, { useState, useEffect } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../utils/AuthContext';
import Logo from '../Logo';
import TabBar from './TabBar';
import { useActivePlatform, ownsAllPlatforms, PLATFORM_META, ALL_PLATFORM, ALL_META } from '../../utils/platforms';
import './Layout.css';

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { platform, switchPlatform, allowed } = useActivePlatform(user);
  const isCombined = platform === ALL_PLATFORM;
  // Image Tools ships with the all-platform (₹999) plan only.
  const hasAllPlan = ownsAllPlatforms(user);
  // Booking parcels is only any use to a seller who has Amazon.
  const hasAmazon = Boolean(user?.isAdmin || (Array.isArray(user?.plans) && user.plans.includes('amazon')));

  useEffect(() => { setMobileOpen(false); }, [location.pathname]);

  const daysLeft = (() => {
    if (!user?.subscription?.currentPeriodEnd) return null;
    const ms = new Date(user.subscription.currentPeriodEnd) - new Date();
    return Math.ceil(ms / (1000 * 60 * 60 * 24));
  })();

  const sellerNavAll = [
    { to: '/app',                 label: 'Dashboard',      icon: '📊', end: true },
    { to: '/app/upload',          label: 'Upload Reports', icon: '📤' },
    { to: '/app/orders',          label: 'Orders',         icon: '📋' },
    { to: '/app/sku',             label: 'SKU Pricing',    icon: '🏷️' },
    { to: '/app/supplier-orders', label: 'Supplier Orders', icon: '📦' },
    { to: '/app/shoppix-order',   label: 'Shoppix Order',   icon: '📝' },
    { to: '/app/scan',            label: 'Scan Label',      icon: '📷' },
    { to: '/app/amazon-shipping', label: 'Amazon Shipping', icon: '📮' },
    { to: '/app/image-tools',     label: 'Image Tools',     icon: '🖼️' },
    { to: '/app/label-editor',    label: 'Label Editor',    icon: '🖨️' },
    { to: '/app/sku-labels',      label: 'SKU Stickers',    icon: '🔖' },
    { to: '/app/product-images',  label: 'Product Images',  icon: '✨' },
    { to: '/app/bedsheet-images', label: 'Bedsheet Images', icon: '🛏️' },
    { to: '/app/cushion-images',  label: 'Cushion Images',  icon: '🪑' },
    { to: '/app/ad-studio',       label: 'Ad Studio',       icon: '📣' },
  ];
  // Combined view is dashboard-only — Upload / Orders / SKU are per-platform,
  // so hide them when 'All Platforms' is active.
  // Image Tools is hidden unless the seller is on the all-platform plan.
  const allPlanOnly = ['/app/image-tools', '/app/product-images', '/app/bedsheet-images', '/app/cushion-images', '/app/ad-studio'];
  const visibleNav = sellerNavAll.filter((item) => {
    if (allPlanOnly.includes(item.to)) return hasAllPlan;
    if (item.to === '/app/amazon-shipping') return hasAmazon;
    return true;
  });
  const sellerNav = isCombined
    ? visibleNav.filter((i) => i.to === '/app' || i.to === '/app/supplier-orders' || i.to === '/app/shoppix-order' || i.to === '/app/scan' || i.to === '/app/amazon-shipping' || i.to === '/app/image-tools' || i.to === '/app/label-editor' || i.to === '/app/sku-labels' || i.to === '/app/product-images'
        || i.to === '/app/bedsheet-images' || i.to === '/app/cushion-images' || i.to === '/app/ad-studio')
    : visibleNav;
  const adminNav = [
    { to: '/admin', label: 'Admin Panel', icon: '⚙️' },
    { to: '/app',   label: 'Seller View', icon: '👁️', end: true },
  ];

  return (
    <div className={`layout ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="brand">
            <Logo variant="icon" size={36} />
            {!collapsed && (
              <div className="brand-text">
                <div className="brand-name">Profx</div>
                <div className="brand-tag">Profit tracker</div>
              </div>
            )}
          </div>
          <button className="collapse-btn" onClick={() => setCollapsed((c) => !c)} title="Toggle sidebar">
            {collapsed ? '›' : '‹'}
          </button>
        </div>

        {/* Platform switcher — shown when the user owns more than one platform,
            or owns all three (so the 'All' option is available). */}
        {allowed.length > 1 && (
          <div className={`platform-switcher ${collapsed ? 'is-collapsed' : ''}`}>
            {!collapsed && <div className="platform-switcher-label">Marketplace</div>}
            <div className="platform-pills">
              {allowed.map((p) => {
                const meta = p === ALL_PLATFORM ? ALL_META : PLATFORM_META[p];
                const active = p === platform;
                return (
                  <button
                    key={p}
                    type="button"
                    className={`platform-pill ${active ? 'is-active' : ''}`}
                    style={active ? { borderColor: meta.color, color: meta.color } : undefined}
                    onClick={() => !active && switchPlatform(p)}
                    title={meta.label}
                    aria-label={meta.label}
                  >
                    {p === ALL_PLATFORM ? (
                      <span className="platform-pill-emoji">{meta.emoji}</span>
                    ) : (
                      <img className="platform-pill-icon" src={meta.logo} alt="" />
                    )}
                    {!collapsed && <span className="platform-pill-label">{meta.label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <nav className="sidenav">
          {!collapsed && <div className="nav-section">Workspace</div>}
          {sellerNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            >
              <span className="nav-icon">{item.icon}</span>
              {!collapsed && <span className="nav-label">{item.label}</span>}
            </NavLink>
          ))}

          {user?.isAdmin && (
            <>
              {!collapsed && <div className="nav-section">Admin</div>}
              {adminNav.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                >
                  <span className="nav-icon">{item.icon}</span>
                  {!collapsed && <span className="nav-label">{item.label}</span>}
                </NavLink>
              ))}
            </>
          )}
        </nav>

        <div className="sidebar-bottom">
          <div className="user-card user-card-clickable" onClick={() => navigate('/app/profile')} title="Profile & Settings">
            <div className="avatar">{(user?.email || '?').slice(0, 1).toUpperCase()}</div>
            {!collapsed && (
              <>
                <div className="user-meta">
                  <div className="user-email" title={user?.email}>{user?.name || user?.email}</div>
                  <div className="user-role">{user?.isAdmin ? 'Admin' : 'Seller'}</div>
                </div>
                <span className="user-settings-icon">⚙</span>
              </>
            )}
          </div>
          <button className="signout-btn" onClick={(e) => { e.stopPropagation(); logout(); }} title="Sign out">
            <span className="signout-icon">⏻</span>
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Without something to tap away on, the drawer can only be closed from
          the More tab, which is easy to miss. Phone only. */}
      <div
        className={`sidebar-backdrop ${mobileOpen ? 'is-open' : ''}`}
        onClick={() => setMobileOpen(false)}
        aria-hidden="true"
      />

      <main className="main">
        {daysLeft !== null && daysLeft >= 0 && daysLeft <= 7 && !user?.isAdmin && (
          <div className="sub-warning">
            ⚠ Your subscription expires in <strong>{daysLeft} day{daysLeft === 1 ? '' : 's'}</strong>. Please renew to avoid interruption.
          </div>
        )}
        <div className="main-inner">{children}</div>
      </main>

      <TabBar onMore={() => setMobileOpen((v) => !v)} moreOpen={mobileOpen} />
    </div>
  );
}
