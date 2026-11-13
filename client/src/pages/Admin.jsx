import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE, patch, tokenStore } from '../api';
import { useApi, useDebounced } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  Avatar,
  Badge,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PriceDelta,
  Rating,
  StatCard,
  Tabs,
  VerifiedTick,
} from '../components/ui';
import {
  ArrowRight,
  BookmarkIcon,
  BuildingIcon,
  ChartIcon,
  CheckIcon,
  ClockIcon,
  DownloadIcon,
  MailIcon,
  PinIcon,
  SearchIcon,
  ShieldIcon,
  SparkIcon,
  TrendIcon,
  TruckIcon,
  UserIcon,
} from '../components/Icons';
import { formatDateTime, formatNumber, formatPrice, timeAgo, unitLabel } from '../lib/format';

const ROLE_TONE = { contractor: 'neutral', supplier: 'ink', admin: 'amber' };

function ComparisonChart({ series }) {
  if (!series?.length) return null;
  const max = Math.max(...series.map((d) => d.count), 1);
  return (
    <div className="admin-chart" role="img" aria-label="Comparisons run over the last 14 days">
      {series.map((d, i) => (
        <div key={d.day} className="admin-chart__col" title={`${d.day}: ${d.count} comparisons`}>
          <span className="admin-chart__value">{d.count || ''}</span>
          <div className="admin-chart__track">
            <div
              className={`admin-chart__bar${i === series.length - 1 ? ' is-today' : ''}`}
              style={{ height: `${Math.max(4, (d.count / max) * 100)}%` }}
            />
          </div>
          <span className="admin-chart__label">
            {new Date(`${d.day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function Admin() {
  const { user } = useAuth();
  const { success, error: toastError } = useToast();
  const [tab, setTab] = useState('overview');
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 350);
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('false');
  const [busyId, setBusyId] = useState(null);
  const [downloading, setDownloading] = useState(false);

  const overview = useApi('/admin/overview');
  const usersPath =
    tab === 'users'
      ? `/admin/users?${new URLSearchParams({
          ...(roleFilter ? { role: roleFilter } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(debounced ? { search: debounced } : {}),
        }).toString()}`
      : null;
  const users = useApi(usersPath, { deps: [roleFilter, statusFilter, debounced] });

  const suppliersPath =
    tab === 'suppliers'
      ? `/admin/suppliers${supplierFilter === 'all' ? '' : `?verified=${supplierFilter}`}`
      : null;
  const suppliers = useApi(suppliersPath, { deps: [supplierFilter] });

  const prices = useApi(tab === 'prices' ? '/admin/price-updates?limit=100' : null);

  const data = overview.data;
  const kpis = data?.kpis;

  const tabs = useMemo(
    () => [
      { id: 'overview', label: 'Overview' },
      { id: 'users', label: 'Users' },
      { id: 'suppliers', label: 'Suppliers' },
      { id: 'prices', label: 'Price updates' },
    ],
    [],
  );

  const verifySupplier = async (supplier, verified) => {
    setBusyId(supplier.id);
    try {
      await patch(`/admin/suppliers/${supplier.id}/verify`, { verified });
      success(`${supplier.companyName} ${verified ? 'verified' : 'moved back to pending'}.`);
      overview.refetch();
      if (tab === 'suppliers') suppliers.refetch();
    } catch (err) {
      toastError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const toggleUser = async (row) => {
    const next = row.status === 'active' ? 'suspended' : 'active';
    setBusyId(row.id);
    try {
      await patch(`/admin/users/${row.id}/status`, { status: next });
      users.setData(users.data.map((u) => (u.id === row.id ? { ...u, status: next } : u)));
      success(`${row.name} ${next === 'active' ? 'reactivated' : 'suspended'}.`);
      overview.refetch();
    } catch (err) {
      toastError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const downloadReport = async () => {
    setDownloading(true);
    try {
      const res = await fetch(`${API_BASE}/api/admin/report.csv`, {
        headers: { authorization: `Bearer ${tokenStore.get()}` },
      });
      if (!res.ok) throw new Error('Could not generate the report');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'buildprice-listing-report.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      success('Listing report downloaded as CSV.');
    } catch (err) {
      toastError(err.message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="page admin-page">
      <div className="page-head admin-head">
        <div className="container">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <span className="is-current">Admin panel</span>
          </nav>
          <div className="page-head__row">
            <div>
              <p className="eyebrow">Operations console</p>
              <h1>Marketplace control room</h1>
              <p>
                Signed in as {user?.name}. Monitor demand, verify suppliers and keep the price book honest.
              </p>
            </div>
            <div className="page-head__tools">
              <button type="button" className="btn btn--secondary btn--sm" onClick={downloadReport} disabled={downloading}>
                <DownloadIcon size={15} /> {downloading ? 'Preparing…' : 'Download CSV'}
              </button>
              <Link to="/inquiries" className="btn btn--primary btn--sm">
                <MailIcon size={15} /> Inquiry desk
              </Link>
            </div>
          </div>
          <div className="admin-tabs">
            <Tabs tabs={tabs} active={tab} onChange={setTab} ariaLabel="Admin sections" />
          </div>
        </div>
      </div>

      <div className="container page">
        {overview.error ? (
          <ErrorState error={overview.error} onRetry={overview.refetch} title="Could not load the admin overview" />
        ) : overview.loading && !data ? (
          <LoadingBlock rows={5} />
        ) : (
          <>
            {tab === 'overview' && (
              <>
                <div className="stat-grid">
                  <StatCard
                    label="Registered users"
                    value={formatNumber(kpis?.users || 0)}
                    hint={`${formatNumber(kpis?.contractors || 0)} contractors · ${formatNumber(kpis?.supplierUsers || 0)} suppliers`}
                    icon={<UserIcon size={18} />}
                  />
                  <StatCard
                    label="Comparisons · 7 days"
                    value={formatNumber(kpis?.comparisons7d || 0)}
                    hint="material comparisons run"
                    icon={<ChartIcon size={18} />}
                    delta={<PriceDelta value={kpis?.comparisonsGrowthPct} />}
                  />
                  <StatCard
                    label="Price updates · 7 days"
                    value={formatNumber(kpis?.priceUpdates7d || 0)}
                    hint={`${formatNumber(kpis?.activeSuppliers7d || 0)} suppliers active`}
                    icon={<TrendIcon size={18} />}
                    delta={<PriceDelta value={kpis?.priceUpdateGrowthPct} />}
                  />
                  <StatCard
                    label="Verified suppliers"
                    value={formatNumber(kpis?.verifiedSuppliers || 0)}
                    hint={`${formatNumber(kpis?.pendingVerification || 0)} pending review`}
                    icon={<ShieldIcon size={18} />}
                    tone={kpis?.pendingVerification ? 'accent' : 'default'}
                  />
                </div>

                <div className="dash-grid">
                  <section className="panel">
                    <div className="panel__head">
                      <div>
                        <h2>Comparisons run · last 14 days</h2>
                        <p className="muted">Demand signal across every material category</p>
                      </div>
                      <Badge tone="ink">{formatNumber(kpis?.comparisons || 0)} all time</Badge>
                    </div>
                    <ComparisonChart series={data?.comparisonSeries || []} />
                    <div className="admin-chart__foot">
                      <span><CheckIcon size={13} /> {formatNumber(kpis?.comparisons7d || 0)} in the last 7 days</span>
                      <span><ClockIcon size={13} /> Avg. reply {kpis?.avgResponseHours != null ? `${kpis.avgResponseHours} hr` : '—'}</span>
                    </div>
                  </section>

                  <section className="panel">
                    <div className="panel__head">
                      <div>
                        <h2>Top materials · 30 days</h2>
                        <p className="muted">What contractors are shopping for</p>
                      </div>
                      <SparkIcon size={18} />
                    </div>
                    {!data?.topMaterials?.length ? (
                      <EmptyState title="No comparisons yet" body="Demand will appear here as contractors compare materials." />
                    ) : (
                      <ol className="rank-list">
                        {data.topMaterials.map((m, i) => (
                          <li key={m.id}>
                            <span className="rank-list__num">{String(i + 1).padStart(2, '0')}</span>
                            <div className="rank-list__body">
                              <Link to={`/materials/${m.slug}`}>{m.name}</Link>
                              <span>{m.category} · per {unitLabel(m.unit)}</span>
                            </div>
                            <strong>{formatNumber(m.comparisons)}</strong>
                            <div className="rank-list__bar">
                              <i style={{ width: `${(m.comparisons / data.topMaterials[0].comparisons) * 100}%` }} />
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                </div>

                <div className="dash-grid dash-grid--reverse">
                  <section className="panel">
                    <div className="panel__head">
                      <div>
                        <h2>Verification queue</h2>
                        <p className="muted">New suppliers waiting for a GSTIN check</p>
                      </div>
                      <Badge tone={kpis?.pendingVerification ? 'amber' : 'green'} dot>
                        {kpis?.pendingVerification || 0} pending
                      </Badge>
                    </div>
                    {!data?.pendingSuppliers?.length ? (
                      <EmptyState title="Queue is clear" body="Every supplier on the marketplace is verified." icon={<ShieldIcon size={22} />} />
                    ) : (
                      <div className="admin-list">
                        {data.pendingSuppliers.map((s) => (
                          <div key={s.id} className="admin-list__row">
                            <Avatar name={s.companyName} size={38} tone="ink" />
                            <div className="admin-list__body">
                              <Link to={`/suppliers/${s.id}`}>{s.companyName}</Link>
                              <span>
                                <PinIcon size={12} /> {s.city} · {s.gstin || 'No GSTIN'} · {s.listings} listings
                              </span>
                            </div>
                            <button
                              type="button"
                              className="btn btn--secondary btn--xs"
                              onClick={() => verifySupplier(s, true)}
                              disabled={busyId === s.id}
                            >
                              {busyId === s.id ? 'Saving…' : 'Verify'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="panel">
                    <div className="panel__head">
                      <div>
                        <h2>Latest price updates</h2>
                        <p className="muted">Live feed from supplier catalogues</p>
                      </div>
                      <button type="button" className="text-link" onClick={() => setTab('prices')}>
                        Full feed <ArrowRight size={14} />
                      </button>
                    </div>
                    <div className="admin-list admin-list--compact">
                      {(data?.recentUpdates || []).slice(0, 7).map((u) => (
                        <div key={u.id} className="admin-list__row">
                          <span className="feed-dot" aria-hidden="true" />
                          <div className="admin-list__body">
                            <Link to={`/materials/${u.materialSlug}`}>{u.materialName}</Link>
                            <span>{u.supplierName} · {u.city}</span>
                          </div>
                          <strong>{formatPrice(u.price)}</strong>
                          <span className="admin-list__time">{timeAgo(u.at)}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>

                <div className="dash-grid">
                  <section className="panel">
                    <div className="panel__head">
                      <div>
                        <h2>City demand · 30 days</h2>
                        <p className="muted">Where comparisons are coming from</p>
                      </div>
                      <PinIcon size={17} />
                    </div>
                    <div className="city-demand">
                      {(data?.cityDemand || []).map((c) => {
                        const max = Math.max(...data.cityDemand.map((x) => x.comparisons), 1);
                        return (
                          <div key={c.city} className="city-demand__row">
                            <span>{c.city}</span>
                            <div className="city-demand__bar"><i style={{ width: `${(c.comparisons / max) * 100}%` }} /></div>
                            <strong>{formatNumber(c.comparisons)}</strong>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <section className="panel">
                    <div className="panel__head">
                      <div>
                        <h2>Category coverage</h2>
                        <p className="muted">Materials, listings and average price</p>
                      </div>
                      <BookmarkIcon size={17} />
                    </div>
                    <div className="price-table-wrap">
                      <table className="price-table price-table--admin">
                        <thead>
                          <tr>
                            <th>Category</th>
                            <th>Materials</th>
                            <th>Listings</th>
                            <th>Avg. price</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(data?.categoryCoverage || []).map((c) => (
                            <tr key={c.category}>
                              <td>{c.category}</td>
                              <td className="num">{c.materials}</td>
                              <td className="num">{formatNumber(c.listings)}</td>
                              <td className="num">{c.avgPrice ? formatPrice(c.avgPrice) : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              </>
            )}

            {tab === 'users' && (
              <section className="panel">
                <div className="panel__head panel__head--wrap">
                  <div>
                    <h2>User accounts</h2>
                    <p className="muted">Search, filter and suspend accounts that break marketplace rules</p>
                  </div>
                  <div className="panel__head-actions">
                    <div className="input-icon input-icon--sm">
                      <SearchIcon size={15} />
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Name, email or company"
                        aria-label="Search users"
                      />
                    </div>
                    <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Filter by role">
                      <option value="">All roles</option>
                      <option value="contractor">Contractors</option>
                      <option value="supplier">Suppliers</option>
                      <option value="admin">Admins</option>
                    </select>
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
                      <option value="">Any status</option>
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </div>
                </div>

                {users.error ? (
                  <ErrorState error={users.error} onRetry={users.refetch} />
                ) : users.loading && !users.data ? (
                  <LoadingBlock rows={5} />
                ) : !users.data?.length ? (
                  <EmptyState title="No users match this filter" body="Try a different role, status or search term." />
                ) : (
                  <div className="price-table-wrap">
                    <table className="price-table price-table--admin admin-table">
                      <thead>
                        <tr>
                          <th>User</th>
                          <th>Role</th>
                          <th>City</th>
                          <th>Inquiries</th>
                          <th>Joined</th>
                          <th>Status</th>
                          <th aria-label="Actions" />
                        </tr>
                      </thead>
                      <tbody>
                        {users.data.map((u) => (
                          <tr key={u.id}>
                            <td>
                              <div className="admin-user">
                                <Avatar name={u.name} size={34} tone={u.role === 'admin' ? 'amber' : 'ink'} />
                                <div>
                                  <strong>{u.name}</strong>
                                  <span>{u.email}</span>
                                </div>
                              </div>
                            </td>
                            <td>
                              <Badge tone={ROLE_TONE[u.role] || 'neutral'}>{u.role}</Badge>
                            </td>
                            <td>{u.city || '—'}</td>
                            <td className="num">{formatNumber(u.inquiriesSent)}</td>
                            <td>{formatDateTime(u.createdAt)}</td>
                            <td>
                              <Badge tone={u.status === 'active' ? 'green' : 'red'} dot>
                                {u.status}
                              </Badge>
                            </td>
                            <td>
                              {u.id === user?.id ? (
                                <span className="muted">You</span>
                              ) : (
                                <button
                                  type="button"
                                  className={`btn btn--xs ${u.status === 'active' ? 'btn--danger-ghost' : 'btn--secondary'}`}
                                  onClick={() => toggleUser(u)}
                                  disabled={busyId === u.id}
                                >
                                  {busyId === u.id ? 'Saving…' : u.status === 'active' ? 'Suspend' : 'Reactivate'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {tab === 'suppliers' && (
              <section className="panel">
                <div className="panel__head panel__head--wrap">
                  <div>
                    <h2>Supplier verification</h2>
                    <p className="muted">Review GSTIN, address and catalogue before approving a verified badge</p>
                  </div>
                  <div className="segmented segmented--light">
                    <button
                      type="button"
                      className={supplierFilter === 'false' ? 'is-active' : ''}
                      onClick={() => setSupplierFilter('false')}
                    >
                      Pending
                    </button>
                    <button
                      type="button"
                      className={supplierFilter === 'true' ? 'is-active' : ''}
                      onClick={() => setSupplierFilter('true')}
                    >
                      Verified
                    </button>
                    <button
                      type="button"
                      className={supplierFilter === 'all' ? 'is-active' : ''}
                      onClick={() => setSupplierFilter('all')}
                    >
                      All
                    </button>
                  </div>
                </div>

                {suppliers.error ? (
                  <ErrorState error={suppliers.error} onRetry={suppliers.refetch} />
                ) : suppliers.loading && !suppliers.data ? (
                  <LoadingBlock rows={5} />
                ) : !suppliers.data?.length ? (
                  <EmptyState
                    title={supplierFilter === 'false' ? 'No suppliers waiting' : 'No suppliers in this filter'}
                    body="Verification decisions are reversible — you can move a supplier back to pending at any time."
                    icon={<BuildingIcon size={22} />}
                  />
                ) : (
                  <div className="price-table-wrap">
                    <table className="price-table price-table--admin admin-table">
                      <thead>
                        <tr>
                          <th>Supplier</th>
                          <th>Location</th>
                          <th>GSTIN</th>
                          <th>Listings</th>
                          <th>Updates · 7d</th>
                          <th>Rating</th>
                          <th>Status</th>
                          <th aria-label="Actions" />
                        </tr>
                      </thead>
                      <tbody>
                        {suppliers.data.map((s) => (
                          <tr key={s.id}>
                            <td>
                              <div className="admin-user">
                                <Avatar name={s.companyName} size={34} tone="ink" />
                                <div>
                                  <Link to={`/suppliers/${s.id}`}>{s.companyName}</Link>
                                  <span>{s.category}</span>
                                </div>
                              </div>
                            </td>
                            <td>{s.city}<br /><span className="muted">{s.state}</span></td>
                            <td className="mono">{s.gstin || '—'}</td>
                            <td className="num">{formatNumber(s.listingCount)}</td>
                            <td className="num">{formatNumber(s.updates7d)}</td>
                            <td><Rating value={s.rating} count={s.reviewCount} compact /></td>
                            <td>
                              {s.verified ? (
                                <Badge tone="green" dot>Verified</Badge>
                              ) : (
                                <Badge tone="amber" dot>Pending</Badge>
                              )}
                            </td>
                            <td>
                              <button
                                type="button"
                                className={`btn btn--xs ${s.verified ? 'btn--ghost' : 'btn--secondary'}`}
                                onClick={() => verifySupplier(s, !s.verified)}
                                disabled={busyId === s.id}
                              >
                                {busyId === s.id ? 'Saving…' : s.verified ? 'Revoke' : 'Verify'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {tab === 'prices' && (
              <section className="panel">
                <div className="panel__head">
                  <div>
                    <h2>Price update feed</h2>
                    <p className="muted">Every rate change, newest first · last 100 entries</p>
                  </div>
                  <button type="button" className="btn btn--secondary btn--sm" onClick={prices.refetch}>
                    Refresh
                  </button>
                </div>

                {prices.error ? (
                  <ErrorState error={prices.error} onRetry={prices.refetch} />
                ) : prices.loading && !prices.data ? (
                  <LoadingBlock rows={6} />
                ) : !prices.data?.length ? (
                  <EmptyState title="No price updates yet" body="Supplier rate changes will appear here." />
                ) : (
                  <div className="price-table-wrap">
                    <table className="price-table price-table--admin admin-table">
                      <thead>
                        <tr>
                          <th>Material</th>
                          <th>Supplier</th>
                          <th>City</th>
                          <th>New rate</th>
                          <th>Previous</th>
                          <th>Change</th>
                          <th>When</th>
                        </tr>
                      </thead>
                      <tbody>
                        {prices.data.map((p) => (
                          <tr key={p.id}>
                            <td>
                              <Link to={`/materials/${p.materialSlug}`}>{p.materialName}</Link>
                              <span className="pt-unit">per {unitLabel(p.unit)}</span>
                            </td>
                            <td><Link to={`/suppliers/${p.supplierId}`}>{p.supplierName}</Link></td>
                            <td>{p.city}</td>
                            <td className="num"><strong>{formatPrice(p.price)}</strong></td>
                            <td className="num">{p.prevPrice ? formatPrice(p.prevPrice) : '—'}</td>
                            <td>{p.changePct == null ? <span className="muted">first entry</span> : <PriceDelta value={p.changePct} />}</td>
                            <td>{timeAgo(p.at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
