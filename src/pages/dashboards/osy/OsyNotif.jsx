import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import OsySideBar from '../../../components/osySideBar';
import "./OsyNotif.css"

const API = "/api";
const STORAGE = API.replace('/api', '/storage'); // where uploaded images are served from
const PAGE_SIZE = 10; // notifications shown per page

function getCookie(name) {
   const value = `; ${document.cookie}`;
   const parts = value.split(`; ${name}=`);
   if (parts.length === 2) return decodeURIComponent(parts.pop().split(";").shift());
}

function timeAgo(dateStr) {
   const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
   if (seconds < 60) return 'Just now';
   const minutes = Math.floor(seconds / 60);
   if (minutes < 60) return `${minutes} min${minutes > 1 ? 's' : ''} ago`;
   const hours = Math.floor(minutes / 60);
   if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`;
   const days = Math.floor(hours / 24);
   if (days < 7) return `${days} day${days > 1 ? 's' : ''} ago`;
   return new Date(dateStr).toLocaleDateString(undefined, {
      month: 'short', day: 'numeric', year: 'numeric',
   });
}

const DAY_LABEL = {
   mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun',
};

// "08:00" or "08:00:00" -> "8:00 AM"
function formatTime(value) {
   const [hour, minute] = String(value).split(':');
   return `${Number(hour) % 12 || 12}:${minute} ${Number(hour) >= 12 ? 'PM' : 'AM'}`;
}

function formatTimeRange(start, end) {
   return start && end ? `${formatTime(start)} to ${formatTime(end)}` : '';
}

// "2028-10-17" -> "Oct 17, 2028"
function formatDate(value) {
   if (!value) return '';
   return new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, {
      month: 'short', day: 'numeric', year: 'numeric',
   });
}

// Label/value pairs for the program preview. Blank values are left out.
function programFacts(program) {
   const days = (program.schedule_days || []).map((d) => DAY_LABEL[d] || d).join(', ');
   const classTime = formatTimeRange(program.schedule_start, program.schedule_end);
   const separate = days && classTime;

   return [
      ['Training days', separate ? days : ''],
      ['Class time', separate ? classTime : ''],
      // older programs only have a typed schedule
      ['Schedule', separate ? '' : program.schedule],
      ['Break', formatTimeRange(program.break_start, program.break_end)],
      ['Duration', [
         program.duration_days ? `${program.duration_days} days` : '',
         program.duration_hours ? `${program.duration_hours} hours` : '',
      ].filter(Boolean).join(', ')],
      ['Slots left', program.slots > 0 ? `${program.slots_left ?? program.slots} of ${program.slots}` : ''],
      ['Currently enrolled', program.enrolled_count ?? ''],
   ].filter(([, value]) => value !== undefined && value !== null && value !== '');
}

function programStatus(program) {
   if (program.status !== 'active') return ['Not currently open', 'osyNotifPillMuted'];
   if (program.slots > 0 && program.slots_left === 0) return ['No slots left', 'osyNotifPillFull'];
   return ['Open for enrollment', 'osyNotifPillOpen'];
}

const STATUS_ICON = {
   'Referred': (
      <>
         <line x1="22" y1="2" x2="11" y2="13" />
         <polygon points="22 2 15 22 11 13 2 9 22 2" />
      </>
   ),
   'Reason requested': (
      <>
         <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </>
   ),
   'Withdrawn': (
      <>
         <polyline points="9 14 4 9 9 4" />
         <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
      </>
   ),
   'Accepted by Maxima': (
      <>
         <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
         <polyline points="22 4 12 14.01 9 11.01" />
      </>
   ),
   'Requirement added': (
      <>
         <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
         <polyline points="14 2 14 8 20 8" />
         <line x1="12" y1="18" x2="12" y2="12" />
         <line x1="9" y1="15" x2="15" y2="15" />
      </>
   ),
   'Rejected': (
      <>
         <circle cx="12" cy="12" r="10" />
         <line x1="15" y1="9" x2="9" y2="15" />
         <line x1="9" y1="9" x2="15" y2="15" />
      </>
   ),
   'Training Started': (
      <>
         <circle cx="12" cy="12" r="10" />
         <polygon points="10 8 16 12 10 16 10 8" />
      </>
   ),
   'Completed': (
      <>
         <circle cx="12" cy="8" r="7" />
         <polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88" />
      </>
   ),
   'Dropped': (
      <>
         <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
         <line x1="12" y1="9" x2="12" y2="13" />
         <line x1="12" y1="17" x2="12.01" y2="17" />
      </>
   ),
};

const LEVEL_CLASS = {
   info: 'osyNotifIconInfo',
   success: 'osyNotifIconSuccess',
   warning: 'osyNotifIconWarning',
   danger: 'osyNotifIconDanger',
};

const CATEGORY_LABEL = {
   referral: 'Referral',
   training: 'Training',
};

function NotifIcon({ type, status }) {
   let shape;

   if (type === 'new_announcement') {
      shape = (
         <>
            <path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
         </>
      );
   } else {
      shape = STATUS_ICON[status] || (
         <>
            <path d="M22 10 12 5 2 10l10 5 10-5z" />
            <path d="M6 12v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5" />
         </>
      );
   }

   return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
         {shape}
      </svg>
   );
}

function OsyNotif() {
   const navigate = useNavigate();
   const contentRef = useRef(null); // the scrolling area, so we can jump back to the top on page change

   const [items, setItems] = useState([]);
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState('');
   const [filter, setFilter] = useState('all');
   const [page, setPage] = useState(1);

   // preview modal
   const [selected, setSelected] = useState(null);
   const [program, setProgram] = useState(null);
   const [programLoading, setProgramLoading] = useState(false);
   const [programError, setProgramError] = useState('');

   const token = localStorage.getItem("token"); // same key your Login page saves
   const headers = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
   };

   const load = async () => {
      try {
         const res = await fetch(`${API}/notifications`, { headers });
         if (!res.ok) throw new Error('Failed');
         const json = await res.json();
         setItems(json.data || []);
      } catch (err) {
         setError('Could not load notifications. Please try again.');
      } finally {
         setLoading(false);
      }
   };

   useEffect(() => {
      load();
   }, []);

   const postHeaders = () => ({
      ...headers,
      "X-XSRF-TOKEN": getCookie("XSRF-TOKEN") || "",
   });

   const markRead = async (id) => {
      try {
         const res = await fetch(`${API}/notifications/${id}/read`, {
            method: "POST",
            headers: postHeaders(),
            credentials: "include",
         });
         if (!res.ok) throw new Error(`Failed: ${res.status}`);

         setItems((prev) =>
            prev.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n))
         );
         window.dispatchEvent(new Event("notifications-updated"));
      } catch (err) {
         console.error("Mark as read failed:", err);
      }
   };

   const markAllRead = async () => {
      try {
         const res = await fetch(`${API}/notifications/read-all`, {
            method: "POST",
            headers: postHeaders(),
            credentials: "include",
         });
         if (!res.ok) throw new Error(`Failed: ${res.status}`);

         setItems((prev) =>
            prev.map((n) => ({ ...n, read_at: n.read_at || new Date().toISOString() }))
         );
         window.dispatchEvent(new Event("notifications-updated"));
      } catch (err) {
         console.error("Mark all as read failed:", err);
      }
   };

   const openNotif = async (n) => {
      if (!n.read_at) markRead(n.id);

      // an SK official asked for a reason: go straight to My Training Progress
      if (n.data?.status === 'Reason requested') {
         navigate('/osy/training');
         return;
      }
      // recommendations changed: go to the recommendations page
      if (n.data?.type === 'recommendations_updated') {
         navigate('/osy/recommendations');
         return;
      }
      
      // a new announcement: open it on the Announcements page
      if (n.data?.type === 'new_announcement') {
         navigate(`/osy/announcements?id=${n.data.announcement_id}`);
         return;
      }

      // referral and training updates open My Referrals instead of the program preview
      if (n.data?.type === 'training_status') {
         navigate('/osy/referrals');
         return;
      }

      setSelected(n);
      setProgram(null);
      setProgramError('');

      const programId = n.data?.program_id;
      if (!programId) return;

      setProgramLoading(true);
      try {
         const res = await fetch(`${API}/training-programs/${programId}`, { headers });
         if (res.status === 404) {
            setProgramError('This program is no longer available.');
            return;
         }
         if (!res.ok) throw new Error('Failed');
         const json = await res.json();
         setProgram(json.data || json); // works whether or not your API wraps it in "data"
      } catch (err) {
         setProgramError('Could not load the program details. Please try again.');
      } finally {
         setProgramLoading(false);
      }
   };

   const closeModal = () => {
      setSelected(null);
      setProgram(null);
      setProgramError('');
   };

   // Switching tabs always starts again from page 1
   const changeFilter = (value) => {
      setFilter(value);
      setPage(1);
   };

   const goToPage = (next) => {
      setPage(next);
      contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
   };

   const unreadCount = items.filter((n) => !n.read_at).length;
   const visible = items.filter((n) => {
      if (filter === 'unread') return !n.read_at;
      if (filter === 'all') return true;
      return n.data?.category === filter;
   });

   // Pagination (on the list that is already filtered)
   const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
   const currentPage = Math.min(page, totalPages);
   const pageStart = (currentPage - 1) * PAGE_SIZE;
   const pagedItems = visible.slice(pageStart, pageStart + PAGE_SIZE);

   // details shown in the preview; only the ones that exist on your program are displayed
   const programName = program ? (program.name ?? program.title) : '';
   const programImage = program?.image_path ? `${STORAGE}/${program.image_path}` : '';
   const details = program ? programFacts(program) : [];
   const statusPill = program ? programStatus(program) : null;
   const requirements = program?.all_requirements || [];
   const hasAccreditation = Boolean(program?.ctpr_number || program?.date_issued || program?.valid_until);

   return (
      <>
         <div className='osyNotifBody'>

            <OsySideBar />

            <div className='osyNotifContent' ref={contentRef}>
               <div className='osyNotifInner'>

                  <div className='osyNotifTopRow'>
                     <div>
                        <div className='osyNotifTitle'>Notifications</div>
                        <div className='osyNotifSubtitle'>
                           {unreadCount > 0
                              ? `You have ${unreadCount} unread notification${unreadCount > 1 ? 's' : ''}`
                              : "You're all caught up"}
                        </div>
                     </div>

                     {unreadCount > 0 && (
                        <button className='osyNotifMarkAll' onClick={markAllRead}>
                           Mark all as read
                        </button>
                     )}
                  </div>

                  <div className='osyNotifTabs'>
                     <button
                        className={`osyNotifTab ${filter === 'all' ? 'osyNotifTabActive' : ''}`}
                        onClick={() => changeFilter('all')}
                     >
                        All <span className='osyNotifBadge'>{items.length}</span>
                     </button>
                     <button
                        className={`osyNotifTab ${filter === 'unread' ? 'osyNotifTabActive' : ''}`}
                        onClick={() => changeFilter('unread')}
                     >
                        Unread <span className='osyNotifBadge'>{unreadCount}</span>
                     </button>
                     <button
                        className={`osyNotifTab ${filter === 'referral' ? 'osyNotifTabActive' : ''}`}
                        onClick={() => changeFilter('referral')}
                     >
                        Referrals <span className='osyNotifBadge'>{items.filter((n) => n.data?.category === 'referral').length}</span>
                     </button>
                     <button
                        className={`osyNotifTab ${filter === 'training' ? 'osyNotifTabActive' : ''}`}
                        onClick={() => changeFilter('training')}
                     >
                        Training <span className='osyNotifBadge'>{items.filter((n) => n.data?.category === 'training').length}</span>
                     </button>
                  </div>

                  {loading && <div className='osyNotifState'>Loading notifications...</div>}
                  {error && <div className='osyNotifState osyNotifStateError'>{error}</div>}

                  {!loading && !error && visible.length === 0 && (
                     <div className='osyNotifState'>
                        <div className='osyNotifEmptyIcon'>
                           <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                              <path d="M13.7 21a2 2 0 0 1-3.4 0" />
                           </svg>
                        </div>
                        <div className='osyNotifStateTitle'>
                           {filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
                        </div>
                        <div>New programs and updates will show up here.</div>
                     </div>
                  )}

                  <div className='osyNotifList'>
                     {pagedItems.map((n) => (
                        <div
                           key={n.id}
                           className={`osyNotifItem ${n.read_at ? 'osyNotifRead' : 'osyNotifUnread'}`}
                           onClick={() => openNotif(n)}
                        >
                           <div className={`osyNotifIcon ${LEVEL_CLASS[n.data?.level] || ''}`}>
                              <NotifIcon type={n.data?.type} status={n.data?.status} />
                           </div>

                           <div className='osyNotifText'>
                              <div className='osyNotifItemTitle'>{n.data?.title}</div>
                              <div className='osyNotifItemMessage'>{n.data?.message}</div>
                              {n.data?.requirements_deadline && (
                                 <div className='osyNotifDeadline'>
                                    Submit by {new Date(`${n.data.requirements_deadline}T00:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}
                                 </div>
                              )}
                              {n.data?.requirements?.length > 0 && (
                                 <ul className='osyNotifReqList'>
                                    {n.data.requirements.map((req, i) => (
                                       <li key={i}>{req}</li>
                                    ))}
                                 </ul>
                              )}
                              <div className='osyNotifItemMeta'>
                                 {n.data?.category && (
                                    <span className='osyNotifItemTag'>{CATEGORY_LABEL[n.data.category]}</span>
                                 )}
                                 <span className='osyNotifItemTime'>{timeAgo(n.created_at)}</span>
                              </div>
                           </div>

                           {!n.read_at && <span className='osyNotifDot' />}
                        </div>
                     ))}
                  </div>

                  {totalPages > 1 && (
                     <div className='osyNotifPager'>
                        <span className='osyNotifPagerInfo'>
                           Showing {pageStart + 1}-{pageStart + pagedItems.length} of {visible.length}
                        </span>
                        <div className='osyNotifPagerBtns'>
                           <button
                              type='button'
                              className='osyNotifPagerBtn'
                              onClick={() => goToPage(currentPage - 1)}
                              disabled={currentPage === 1}
                           >
                              Previous
                           </button>
                           <span className='osyNotifPagerInfo'>
                              Page {currentPage} of {totalPages}
                           </span>
                           <button
                              type='button'
                              className='osyNotifPagerBtn'
                              onClick={() => goToPage(currentPage + 1)}
                              disabled={currentPage === totalPages}
                           >
                              Next
                           </button>
                        </div>
                     </div>
                  )}

               </div>
            </div>

            {/* Preview modal: closes only with the buttons, not by clicking outside */}
            {selected && (
               <div className='osyNotifOverlay'>
                  <div className={`osyNotifModal ${selected.data?.program_id ? 'osyNotifModalWide' : ''}`}>

                     <div className='osyNotifModalHeader'>
                        <div className='osyNotifModalHeaderText'>
                           <div className='osyNotifModalHeading'>
                              {program ? (program.sector || 'Training program') : 'Notification'}
                           </div>
                           <div className='osyNotifModalName'>
                              {program ? programName : selected.data?.title}
                           </div>
                           {program && (
                              <div className='osyNotifPills'>
                                 <span className={`osyNotifPill ${statusPill[1]}`}>{statusPill[0]}</span>
                                 {program.tesda_accredited && (
                                    <span className='osyNotifPill osyNotifPillAccredited'>TESDA accredited</span>
                                 )}
                              </div>
                           )}
                        </div>
                        <button className='osyNotifModalClose' onClick={closeModal} aria-label="Close">
                           ✕
                        </button>
                     </div>

                     <div className='osyNotifModalBody'>
                        {programLoading && (
                           <div className='osyNotifModalState'>Loading program details...</div>
                        )}

                        {programError && (
                           <div className='osyNotifModalState osyNotifModalStateError'>{programError}</div>
                        )}

                        {!program && !programLoading && !programError && (
                           <div className='osyNotifModalDesc'>{selected.data?.message}</div>
                        )}

                        {program && (
                           <div className='osyNotifModalColumns'>

                              {(programImage || hasAccreditation) && (
                                 <div className='osyNotifModalSide'>
                                    {programImage && (
                                       <a className='osyNotifModalFlyer' href={programImage} target="_blank" rel="noreferrer">
                                          <img className='osyNotifModalImage' src={programImage} alt={programName} />
                                          <span className='osyNotifModalFlyerHint'>View full image</span>
                                       </a>
                                    )}

                                    {hasAccreditation && (
                                       <div className='osyNotifModalAccred'>
                                          <div className='osyNotifModalSection'>Accreditation</div>
                                          {program.ctpr_number && <div>CTPR no.: {program.ctpr_number}</div>}
                                          {program.date_issued && <div>Date issued: {formatDate(program.date_issued)}</div>}
                                          {program.valid_until && (
                                             <div>
                                                Valid until: {formatDate(program.valid_until)}
                                                {program.validity_status === 'expired' ? ' (expired)' : ''}
                                             </div>
                                          )}
                                       </div>
                                    )}
                                 </div>
                              )}

                              <div className='osyNotifModalMain'>
                                 {details.length > 0 && (
                                    <div className='osyNotifModalGrid'>
                                       {details.map(([label, value]) => (
                                          <div key={label} className='osyNotifModalDetail'>
                                             <div className='osyNotifModalLabel'>{label}</div>
                                             <div className='osyNotifModalValue'>{String(value)}</div>
                                          </div>
                                       ))}
                                    </div>
                                 )}

                                 {program.description && (
                                    <>
                                       <div className='osyNotifModalSection'>About this program</div>
                                       <div className='osyNotifModalDesc'>{program.description}</div>
                                    </>
                                 )}

                                 {requirements.length > 0 && (
                                    <>
                                       <div className='osyNotifModalSection'>Requirements</div>
                                       <ul className='osyNotifModalReqs'>
                                          {requirements.map((item, i) => (
                                             <li key={i} className='osyNotifModalReq'>{item}</li>
                                          ))}
                                       </ul>
                                    </>
                                 )}

                                 <div className='osyNotifModalSection'>How to apply</div>
                                 <div className='osyNotifModalDesc'>
                                    Visit your barangay hall or ask your SK official to refer you.
                                 </div>
                              </div>

                           </div>
                        )}
                     </div>

                     <div className='osyNotifModalFooter'>
                        <button className='osyNotifBtnSecondary' onClick={closeModal}>
                           Close
                        </button>
                        {program && (
                           <button
                              className='osyNotifBtnPrimary'
                              onClick={() => navigate('/osy/courses')}
                           >
                              View in Available Courses
                           </button>
                        )}
                     </div>

                  </div>
               </div>
            )}

         </div>
      </>
   );
}

export default OsyNotif;