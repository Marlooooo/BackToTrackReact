import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MaximaSideBar from '../../../components/maximaSideBar';
import './MaximaReferralNotifications.css';

/* ------------------------------------------------------------------ */
/* API helpers                                                         */
/* ------------------------------------------------------------------ */
function getCookie(name) {
   const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
   return match ? decodeURIComponent(match[2]) : null;
}

async function ensureCsrfCookie() {
   await fetch('/sanctum/csrf-cookie', { credentials: 'include' });
}

/* ------------------------------------------------------------------ */
/* Constants + helpers                                                 */
/* ------------------------------------------------------------------ */
const PAGE_SIZE = 10;

const STATUS_TABS = [
   ['all', 'All'],
   ['unread', 'Unread'],
   ['read', 'Read'],
];

const RANGES = [
   ['all', 'Any time'],
   ['today', 'Today'],
   ['week', 'Last 7 days'],
   ['month', 'Last 30 days'],
];

// Known notification types. Anything new falls back to a readable label.
const TYPE_META = {
   new_referral: { label: 'New referrals', icon: 'assignment_ind' },
   training_concern: { label: 'Concern updates', icon: 'task_alt' },
};

// route of the Maxima Progress Monitoring page
const PROGRESS_ROUTE = '/maxima/monitoring';

// types that open a page when clicked
const LINKED_TYPES = ['new_referral', 'training_concern'];

function typeMeta(type) {
   if (TYPE_META[type]) return TYPE_META[type];
   const label = type
      ? String(type).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
      : 'Other';
   return { label, icon: 'notifications' };
}

function startOfDay(date) {
   const d = new Date(date);
   d.setHours(0, 0, 0, 0);
   return d;
}

function daysAgo(dateString) {
   const diff = startOfDay(new Date()) - startOfDay(dateString);
   return Math.round(diff / 86400000);
}

function timeAgo(dateString) {
   const seconds = Math.floor((Date.now() - new Date(dateString).getTime()) / 1000);
   if (seconds < 60) return 'Just now';
   const minutes = Math.floor(seconds / 60);
   if (minutes < 60) return `${minutes} min ago`;
   const hours = Math.floor(minutes / 60);
   if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`;
   const days = Math.floor(hours / 24);
   if (days < 7) return `${days} day${days > 1 ? 's' : ''} ago`;
   return new Date(dateString).toLocaleDateString('en-PH', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
   });
}

function fullDateTime(dateString) {
   return new Date(dateString).toLocaleString('en-PH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
   });
}

function groupLabel(dateString) {
   const ago = daysAgo(dateString);
   if (ago <= 0) return 'Today';
   if (ago === 1) return 'Yesterday';
   if (ago < 7) return 'Earlier this week';
   return 'Older';
}

function inRange(dateString, range) {
   if (range === 'all') return true;
   const ago = daysAgo(dateString);
   if (range === 'today') return ago <= 0;
   if (range === 'week') return ago < 7;
   if (range === 'month') return ago < 30;
   return true;
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */
function MaximaReferralNotifications() {
   const [notifications, setNotifications] = useState([]);
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState(null);

   const [status, setStatus] = useState('all');
   const [search, setSearch] = useState('');
   const [range, setRange] = useState('all');
   const [type, setType] = useState('all');
   const [page, setPage] = useState(1);

   const panelRef = useRef(null);
   const navigate = useNavigate();

   useEffect(() => {
      fetchNotifications();
      const timer = setInterval(fetchNotifications, 30000);
      return () => clearInterval(timer);
   }, []);

   async function fetchNotifications() {
      try {
         const res = await fetch('/api/notifications', {
            headers: { Accept: 'application/json' },
            credentials: 'include',
         });
         if (!res.ok) throw new Error('Could not load notifications.');
         const data = await res.json();
         const list = Array.isArray(data) ? data : data.data ?? [];
         setNotifications(Array.isArray(list) ? list : []);
         setError(null);
      } catch (err) {
         setError(err.message);
      } finally {
         setLoading(false);
      }
   }

   async function postAction(url) {
      await ensureCsrfCookie();
      const res = await fetch(url, {
         method: 'POST',
         credentials: 'include',
         headers: {
            Accept: 'application/json',
            'X-XSRF-TOKEN': getCookie('XSRF-TOKEN'),
         },
      });
      if (!res.ok) throw new Error('Request failed. Please try again.');
      window.dispatchEvent(new Event('notifications-updated'));
   }

   async function handleClick(n) {
      if (!n.read_at) {
         // Update the screen right away, then confirm with the server
         const now = new Date().toISOString();
         setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read_at: now } : x)));
         try {
            await postAction(`/api/notifications/${n.id}/read`);
         } catch (err) {
            setError(err.message);
            fetchNotifications();
         }
      }

      if (n.data?.type === 'new_referral') {
         navigate('/maxima/referrals'); // adjust to your real Maxima referrals route
      }

      if (n.data?.type === 'training_concern' && n.data?.referral_id) {
         const params = new URLSearchParams({ referral: n.data.referral_id });
         if (n.data.concern_id) params.append('concern', n.data.concern_id);
         navigate(`${PROGRESS_ROUTE}?${params.toString()}`);
      }
   }

   async function markAllAsRead() {
      const now = new Date().toISOString();
      setNotifications((prev) => prev.map((x) => (x.read_at ? x : { ...x, read_at: now })));
      try {
         await postAction('/api/notifications/read-all');
      } catch (err) {
         setError(err.message);
         fetchNotifications();
      }
   }

   function clearFilters() {
      setStatus('all');
      setSearch('');
      setRange('all');
      setType('all');
   }

   /* Counts for the summary and the tabs (always from the full list) */
   const unreadCount = useMemo(() => notifications.filter((n) => !n.read_at).length, [notifications]);
   const readCount = notifications.length - unreadCount;
   const todayCount = useMemo(
      () => notifications.filter((n) => daysAgo(n.created_at) <= 0).length,
      [notifications]
   );

   const tabCount = { all: notifications.length, unread: unreadCount, read: readCount };

   /* Types that actually exist, so the type filter only shows real choices */
   const types = useMemo(() => {
      const found = notifications.map((n) => n.data?.type ?? 'other');
      return [...new Set(found)];
   }, [notifications]);

   const filtersActive = Boolean(status !== 'all' || search.trim() || range !== 'all' || type !== 'all');

   const visible = useMemo(() => {
      const term = search.trim().toLowerCase();

      return notifications.filter((n) => {
         if (status === 'unread' && n.read_at) return false;
         if (status === 'read' && !n.read_at) return false;
         if (type !== 'all' && (n.data?.type ?? 'other') !== type) return false;
         if (!inRange(n.created_at, range)) return false;
         if (term) {
            const text = `${n.data?.title ?? ''} ${n.data?.message ?? ''}`.toLowerCase();
            if (!text.includes(term)) return false;
         }
         return true;
      });
   }, [notifications, status, type, range, search]);

   // Back to page 1 when any filter changes
   useEffect(() => {
      setPage(1);
   }, [status, search, range, type]);

   // Pagination
   const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
   const currentPage = Math.min(page, totalPages);
   const pageStart = (currentPage - 1) * PAGE_SIZE;
   const pageItems = visible.slice(pageStart, pageStart + PAGE_SIZE);
   const pageEnd = pageStart + pageItems.length;

   function changePage(next) {
      setPage(next);
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
   }

   // Group the current page by day (list is already newest first)
   const groups = useMemo(() => {
      const result = [];
      pageItems.forEach((n) => {
         const label = groupLabel(n.created_at);
         const last = result[result.length - 1];
         if (last && last.label === label) last.items.push(n);
         else result.push({ label, items: [n] });
      });
      return result;
   }, [pageItems]);

   const today = new Date().toLocaleDateString('en-PH', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
   });

   return (
      <>
         <div className='maximaDashboardBody'>
            <MaximaSideBar />

            <div className='maximalNotificationsMainContent'>
               <div className='mrn-page'>

                  {/* Header */}
                  <div className='mrn-page-header'>
                     <div>
                        <h1 className='mrn-page-title'>Notifications</h1>
                        <p className='mrn-page-subtitle'>
                           Referrals and concern updates from barangay and SK officials. {today}
                        </p>
                     </div>

                     <button
                        type='button'
                        className='mrn-btn-primary'
                        onClick={markAllAsRead}
                        disabled={unreadCount === 0}
                     >
                        <span className='material-symbols-outlined'>done_all</span>
                        Mark all as read
                     </button>
                  </div>

                  {/* Summary */}
                  <dl className='mrn-stats'>
                     <div className='mrn-stat'>
                        <span className='mrn-stat-icon mrn-stat-icon-alert material-symbols-outlined' aria-hidden='true'>
                           mark_email_unread
                        </span>
                        <div>
                           <dt className='mrn-stat-label'>Unread</dt>
                           <dd className='mrn-stat-value'>{unreadCount}</dd>
                        </div>
                     </div>
                     <div className='mrn-stat'>
                        <span className='mrn-stat-icon material-symbols-outlined' aria-hidden='true'>today</span>
                        <div>
                           <dt className='mrn-stat-label'>Received today</dt>
                           <dd className='mrn-stat-value'>{todayCount}</dd>
                        </div>
                     </div>
                     <div className='mrn-stat'>
                        <span className='mrn-stat-icon material-symbols-outlined' aria-hidden='true'>inbox</span>
                        <div>
                           <dt className='mrn-stat-label'>Total</dt>
                           <dd className='mrn-stat-value'>{notifications.length}</dd>
                        </div>
                     </div>
                  </dl>

                  {/* Panel */}
                  <section className='mrn-panel' ref={panelRef}>
                     <div className='mrn-toolbar'>
                        <div className='mrn-tabs' role='group' aria-label='Filter by status'>
                           {STATUS_TABS.map(([key, label]) => (
                              <button
                                 key={key}
                                 type='button'
                                 className={`mrn-tab ${status === key ? 'mrn-tab-active' : ''}`}
                                 aria-pressed={status === key}
                                 onClick={() => setStatus(key)}
                              >
                                 {label}
                                 <span className='mrn-tab-count'>{tabCount[key]}</span>
                              </button>
                           ))}
                        </div>
                     </div>

                     <div className='mrn-filters'>
                        <div className='mrn-search'>
                           <span className='material-symbols-outlined' aria-hidden='true'>search</span>
                           <input
                              type='text'
                              placeholder='Search notifications'
                              aria-label='Search notifications'
                              value={search}
                              onChange={(e) => setSearch(e.target.value)}
                           />
                           {search && (
                              <button
                                 type='button'
                                 className='mrn-search-clear'
                                 aria-label='Clear search'
                                 onClick={() => setSearch('')}
                              >
                                 <span className='material-symbols-outlined'>close</span>
                              </button>
                           )}
                        </div>

                        <select
                           className='mrn-select'
                           aria-label='Filter by date'
                           value={range}
                           onChange={(e) => setRange(e.target.value)}
                        >
                           {RANGES.map(([key, label]) => (
                              <option key={key} value={key}>{label}</option>
                           ))}
                        </select>

                        {types.length > 1 && (
                           <select
                              className='mrn-select'
                              aria-label='Filter by type'
                              value={type}
                              onChange={(e) => setType(e.target.value)}
                           >
                              <option value='all'>All types</option>
                              {types.map((t) => (
                                 <option key={t} value={t}>{typeMeta(t).label}</option>
                              ))}
                           </select>
                        )}

                        {filtersActive && (
                           <button type='button' className='mrn-link-btn' onClick={clearFilters}>
                              Clear filters
                           </button>
                        )}
                     </div>

                     {error && (
                        <div className='mrn-error' role='alert'>
                           <span className='material-symbols-outlined' aria-hidden='true'>error</span>
                           <span>{error}</span>
                           <button type='button' className='mrn-link-btn' onClick={fetchNotifications}>
                              Try again
                           </button>
                        </div>
                     )}

                     {/* Loading skeleton */}
                     {loading && (
                        <div className='mrn-skeletons' role='status' aria-label='Loading notifications'>
                           {[0, 1, 2, 3].map((i) => (
                              <div className='mrn-skeleton-row' key={i}>
                                 <span className='mrn-skeleton mrn-skeleton-icon' />
                                 <div className='mrn-skeleton-lines'>
                                    <span className='mrn-skeleton mrn-skeleton-line' />
                                    <span className='mrn-skeleton mrn-skeleton-line mrn-skeleton-short' />
                                 </div>
                              </div>
                           ))}
                        </div>
                     )}

                     {/* Empty states */}
                     {!loading && visible.length === 0 && (
                        <div className='mrn-empty'>
                           <span className='mrn-empty-icon material-symbols-outlined' aria-hidden='true'>
                              {filtersActive ? 'filter_list_off' : 'notifications_off'}
                           </span>
                           <p className='mrn-empty-title'>
                              {filtersActive ? 'No notifications match your filters' : 'No notifications yet'}
                           </p>
                           <p className='mrn-empty-text'>
                              {filtersActive
                                 ? 'Try a different search or clear the filters to see everything.'
                                 : 'New referrals from barangay and SK officials will show up here.'}
                           </p>
                           {filtersActive && (
                              <button type='button' className='mrn-btn-ghost' onClick={clearFilters}>
                                 Clear filters
                              </button>
                           )}
                        </div>
                     )}

                     {/* List, grouped by day */}
                     {!loading &&
                        groups.map((group) => (
                           <div className='mrn-group' key={group.label}>
                              <h2 className='mrn-group-title'>{group.label}</h2>
                              <ul className='mrn-list'>
                                 {group.items.map((n) => {
                                    const meta = typeMeta(n.data?.type);
                                    const goes = LINKED_TYPES.includes(n.data?.type);
                                    return (
                                       <li key={n.id} className='mrn-row'>
                                          <button
                                             type='button'
                                             className={`mrn-item ${n.read_at ? 'mrn-read' : 'mrn-unread'}`}
                                             onClick={() => handleClick(n)}
                                          >
                                             <span className='mrn-icon material-symbols-outlined' aria-hidden='true'>
                                                {meta.icon}
                                             </span>

                                             <span className='mrn-body'>
                                                <span className='mrn-item-top'>
                                                   <span className='mrn-item-title'>
                                                      {n.data?.title}
                                                      {!n.read_at && <span className='mrn-new'>New</span>}
                                                   </span>
                                                   <time
                                                      className='mrn-item-time'
                                                      dateTime={n.created_at}
                                                      title={fullDateTime(n.created_at)}
                                                   >
                                                      {timeAgo(n.created_at)}
                                                   </time>
                                                </span>
                                                <span className='mrn-item-text'>{n.data?.message}</span>
                                             </span>

                                             {goes && (
                                                <span className='mrn-chevron material-symbols-outlined' aria-hidden='true'>
                                                   chevron_right
                                                </span>
                                             )}

                                             {!n.read_at && <span className='mrn-sr'>Unread</span>}
                                          </button>
                                       </li>
                                    );
                                 })}
                              </ul>
                           </div>
                        ))}

                     {/* Pager */}
                     {!loading && visible.length > 0 && (
                        <div className='mrn-pager'>
                           <span className='mrn-pager-info'>
                              Showing {pageStart + 1}-{pageEnd} of {visible.length}
                              {filtersActive && notifications.length !== visible.length
                                 ? ` (filtered from ${notifications.length})`
                                 : ''}
                           </span>

                           <div className='mrn-pager-btns'>
                              <button
                                 type='button'
                                 className='mrn-pager-btn'
                                 disabled={currentPage === 1}
                                 onClick={() => changePage(currentPage - 1)}
                              >
                                 Previous
                              </button>
                              <span className='mrn-pager-info'>
                                 Page {currentPage} of {totalPages}
                              </span>
                              <button
                                 type='button'
                                 className='mrn-pager-btn'
                                 disabled={currentPage === totalPages}
                                 onClick={() => changePage(currentPage + 1)}
                              >
                                 Next
                              </button>
                           </div>
                        </div>
                     )}
                  </section>
               </div>
            </div>
         </div>
      </>
   );
}

export default MaximaReferralNotifications;