import { useEffect, useMemo, useRef, useState } from 'react';
import OsySideBar from '../../../components/osySideBar';
import { useSearchParams } from 'react-router-dom';
import './OsyAnnouncement.css';

const PAGE_SIZE = 10; // announcements shown per page

function formatDateTime(value) {
   if (!value) return '—';
   const date = new Date(value);
   if (Number.isNaN(date.getTime())) return '—';
   return date.toLocaleString('en-PH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
   });
}

function isRecent(value) {
   if (!value) return false;
   const date = new Date(value);
   if (Number.isNaN(date.getTime())) return false;
   return Date.now() - date.getTime() < 7 * 24 * 60 * 60 * 1000;
}

function programName(p) {
   return p?.title ?? p?.name ?? `Program #${p?.id}`;
}

function initials(name) {
   return (
      (name ?? 'Maxima')
         .split(' ')
         .filter(Boolean)
         .slice(0, 2)
         .map((w) => w[0])
         .join('')
         .toUpperCase() || 'M'
   );
}

function OsyAnnouncement() {
   const mainRef = useRef(null); // the scrolling area, so we can jump back to the top on page change

   const [announcements, setAnnouncements] = useState([]);
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState(null);
   const [search, setSearch] = useState('');
   const [filter, setFilter] = useState('all');
   const [programFilter, setProgramFilter] = useState('all');
   const [programOpen, setProgramOpen] = useState(false);
   const programRef = useRef(null);
   const [page, setPage] = useState(1);
   const [searchParams, setSearchParams] = useSearchParams();
   const [highlightId, setHighlightId] = useState(null);

   useEffect(() => {
      fetchAnnouncements();
   }, []);

   // Opened from a notification: show the exact announcement
   useEffect(() => {
      const id = Number(searchParams.get('id'));
      if (!id || loading) return;

      const index = announcements.findIndex((a) => a.id === id);
      if (index !== -1) {
         setFilter('all');
         setSearch('');
         setProgramFilter('all');
         setPage(Math.floor(index / PAGE_SIZE) + 1);
         setHighlightId(id);
      }
      setSearchParams({}, { replace: true });
   }, [searchParams, loading, announcements]);

   // Scroll to it, then drop the highlight after a few seconds
   useEffect(() => {
      if (!highlightId) return;
      document.getElementById(`oAnn-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const timer = setTimeout(() => setHighlightId(null), 3500);
      return () => clearTimeout(timer);
   }, [highlightId]);

   async function fetchAnnouncements() {
      setError(null);
      try {
         const res = await fetch('/api/announcements', {
            headers: { Accept: 'application/json' },
            credentials: 'include',
         });
         if (!res.ok) throw new Error('Could not load announcements.');
         setAnnouncements(await res.json());
      } catch (err) {
         setError(err.message);
      } finally {
         setLoading(false);
      }
   }

   const filtered = useMemo(() => {
      const q = search.trim().toLowerCase();
      return announcements.filter((a) => {
         if (filter === 'general' && a.training_program_id) return false;
         if (filter === 'program' && !a.training_program_id) return false;
         if (programFilter !== 'all' && String(a.training_program_id) !== programFilter) return false;
         if (!q) return true;
         return a.title?.toLowerCase().includes(q) || a.content?.toLowerCase().includes(q);
      });
   }, [announcements, search, filter, programFilter]);

   useEffect(() => {
      if (!programOpen) return;
      const close = (e) => {
         if (programRef.current && !programRef.current.contains(e.target)) setProgramOpen(false);
      };
      document.addEventListener('mousedown', close);
      return () => document.removeEventListener('mousedown', close);
   }, [programOpen]);

   // One option per program that has announcements
   const programOptions = useMemo(() => {
      const seen = new Map();
      announcements.forEach((a) => {
         if (a.training_program_id && !seen.has(a.training_program_id)) {
            seen.set(a.training_program_id, programName(a.training_program));
         }
      });
      return [...seen].sort((x, y) => x[1].localeCompare(y[1]));
   }, [announcements]);

   // Pagination (on the list that is already searched and filtered)
   const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
   const currentPage = Math.min(page, totalPages);
   const pageStart = (currentPage - 1) * PAGE_SIZE;
   const pagedAnnouncements = filtered.slice(pageStart, pageStart + PAGE_SIZE);

   function changeFilter(value) {
      setFilter(value);
      if (value === 'general') setProgramFilter('all');
      setPage(1);
   }

   function changeProgram(value) {
      setProgramFilter(value);
      setProgramOpen(false);
      if (value !== 'all' && filter === 'general') setFilter('all');
      setPage(1);
   }

   function changeSearch(value) {
      setSearch(value);
      setPage(1);
   }

   function goToPage(next) {
      setPage(next);
      mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
   }

   const programCount = announcements.filter((a) => a.training_program_id).length;
   const generalCount = announcements.length - programCount;

   const tabs = [
      { key: 'all', label: 'All', count: announcements.length },
      { key: 'general', label: 'General', count: generalCount },
      { key: 'program', label: 'Program-specific', count: programCount },
   ];

   return (
      <div className="oAnn-layout">
         <OsySideBar />

         <main className="oAnn-main" ref={mainRef}>
            {/* ---------- Page header ---------- */}
            <header className="oAnn-header">
               <div>
                  <h1>Announcements</h1>
                  <p className="oAnn-sub">Latest updates, news and reminders from Maxima.</p>
               </div>
            </header>

            {/* ---------- Summary cards ---------- */}
            <section className="oAnn-stats">
               <div className="oAnn-stat">
                  <div className="oAnn-statIcon total">
                     <i className="las la-comment-dots"></i>
                  </div>
                  <div>
                     <strong>{announcements.length}</strong>
                     <span>Total announcements</span>
                  </div>
               </div>
               <div className="oAnn-stat">
                  <div className="oAnn-statIcon general">
                     <i className="las la-globe"></i>
                  </div>
                  <div>
                     <strong>{generalCount}</strong>
                     <span>General</span>
                  </div>
               </div>
               <div className="oAnn-stat">
                  <div className="oAnn-statIcon program">
                     <i className="las la-graduation-cap"></i>
                  </div>
                  <div>
                     <strong>{programCount}</strong>
                     <span>Program-specific</span>
                  </div>
               </div>
            </section>

            {error && <div className="oAnn-error">{error}</div>}

            {/* ---------- List card ---------- */}
            <section className="oAnn-panel">
               <div className="oAnn-toolbar">
                  <div className="oAnn-tabs">
                     {tabs.map((t) => (
                        <button
                           key={t.key}
                           type="button"
                           className={`oAnn-tab ${filter === t.key ? 'active' : ''}`}
                           onClick={() => changeFilter(t.key)}
                        >
                           {t.label}
                           <span className="oAnn-tabCount">{t.count}</span>
                        </button>
                     ))}
                  </div>

                  <div className="oAnn-programWrap" ref={programRef}>
                     <button
                        type="button"
                        className={`oAnn-programBtn ${programFilter !== 'all' ? 'active' : ''}`}
                        title={programFilter === 'all' ? 'All programs' : programOptions.find(([id]) => String(id) === programFilter)?.[1]}
                        onClick={() => setProgramOpen((open) => !open)}
                     >
                        <i className="las la-graduation-cap"></i>
                        <span className="oAnn-programBtnText">
                           {programFilter === 'all'
                              ? 'All programs'
                              : programOptions.find(([id]) => String(id) === programFilter)?.[1]}
                        </span>
                        <i className={`las la-angle-down oAnn-programCaret ${programOpen ? 'open' : ''}`}></i>
                     </button>

                     {programOpen && (
                        <div className="oAnn-programMenu">
                           <button
                              type="button"
                              className={`oAnn-programItem ${programFilter === 'all' ? 'selected' : ''}`}
                              onClick={() => changeProgram('all')}
                           >
                              <span className="oAnn-programItemText">All programs</span>
                              <span className="oAnn-programItemCount">{programCount}</span>
                           </button>

                           {programOptions.map(([id, name]) => (
                              <button
                                 key={id}
                                 type="button"
                                 className={`oAnn-programItem ${programFilter === String(id) ? 'selected' : ''}`}
                                 onClick={() => changeProgram(String(id))}
                              >
                                 <span className="oAnn-programItemText">{name}</span>
                                 <span className="oAnn-programItemCount">
                                    {announcements.filter((a) => a.training_program_id === id).length}
                                 </span>
                              </button>
                           ))}
                        </div>
                     )}
                  </div>

                  <div className="oAnn-searchBox">
                     <i className="las la-search"></i>
                     <input
                        type="text"
                        placeholder="Search announcements..."
                        value={search}
                        onChange={(e) => changeSearch(e.target.value)}
                     />
                  </div>
               </div>

               <div className="oAnn-list">
                  {loading && (
                     <>
                        <div className="oAnn-skeleton" />
                        <div className="oAnn-skeleton" />
                        <div className="oAnn-skeleton" />
                     </>
                  )}

                  {!loading && !error && filtered.length === 0 && (
                     <div className="oAnn-empty">
                        <div className="oAnn-emptyIcon">
                           <i className="las la-bullhorn"></i>
                        </div>
                        <strong>No announcements found</strong>
                        <p>
                           {announcements.length === 0
                              ? 'Check back later for updates from Maxima.'
                              : 'Try a different search or filter.'}
                        </p>
                     </div>
                  )}

                  {pagedAnnouncements.map((a) => (
                     <article
                        key={a.id}
                        id={`oAnn-${a.id}`}
                        className={`oAnn-row ${a.training_program ? 'program' : ''} ${highlightId === a.id ? 'highlight' : ''}`}
                     >
                        <div className="oAnn-rowIcon">
                           <i
                              className={`las ${
                                 a.training_program ? 'la-graduation-cap' : 'la-info-circle'
                              }`}
                           ></i>
                        </div>

                        <div className="oAnn-rowBody">
                           <div className="oAnn-rowTitle">
                              <h3>{a.title}</h3>
                              <span className={`oAnn-badge ${a.training_program ? 'program' : ''}`}>
                                 {a.training_program ? programName(a.training_program) : 'General'}
                              </span>
                              {isRecent(a.posted_at) && <span className="oAnn-new">New</span>}
                           </div>

                           <p className="oAnn-content">{a.content}</p>

                           <div className="oAnn-meta">
                              <span className="oAnn-author">
                                 <span className="oAnn-avatar">{initials(a.author?.name)}</span>
                                 {a.author?.name ?? 'Maxima'}
                              </span>
                              <span className="oAnn-dot" />
                              <span className="oAnn-date">
                                 <i className="las la-clock"></i>
                                 {formatDateTime(a.posted_at)}
                              </span>
                           </div>
                        </div>
                     </article>
                  ))}
               </div>

               {!loading && totalPages > 1 && (
                  <div className="oAnn-pager">
                     <span className="oAnn-pagerInfo">
                        Showing {pageStart + 1}-{pageStart + pagedAnnouncements.length} of {filtered.length}
                     </span>
                     <div className="oAnn-pagerBtns">
                        <button
                           type="button"
                           className="oAnn-pagerBtn"
                           onClick={() => goToPage(currentPage - 1)}
                           disabled={currentPage === 1}
                        >
                           Previous
                        </button>
                        <span className="oAnn-pagerInfo">
                           Page {currentPage} of {totalPages}
                        </span>
                        <button
                           type="button"
                           className="oAnn-pagerBtn"
                           onClick={() => goToPage(currentPage + 1)}
                           disabled={currentPage === totalPages}
                        >
                           Next
                        </button>
                     </div>
                  </div>
               )}
            </section>
         </main>
      </div>
   );
}

export default OsyAnnouncement;