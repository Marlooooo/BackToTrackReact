import { useCallback, useEffect, useRef, useState } from 'react';
import MaximaSideBar from '../../../components/maximaSideBar';
import './MaximaReferrals.css';


/* -------------------------------------------------------------------------- */
/* API helpers (Sanctum cookie + CSRF, same as BarangayOsyManagement)         */
/* -------------------------------------------------------------------------- */

class ApiError extends Error {
   constructor(message, status, body) {
      super(message);
      this.status = status;
      this.body = body;
   }
}

function getCookie(name) {
   const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
   return match ? decodeURIComponent(match[2]) : null;
}

async function ensureCsrfCookie() {
   await fetch('/sanctum/csrf-cookie', { credentials: 'include' });
}

async function apiFetch(url, { method = 'GET', body } = {}) {
   const isWrite = method !== 'GET';

   if (isWrite) {
      await ensureCsrfCookie();
   }

   const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: {
         Accept: 'application/json',
         ...(body !== undefined && { 'Content-Type': 'application/json' }),
         ...(isWrite && { 'X-XSRF-TOKEN': getCookie('XSRF-TOKEN') }),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
   });

   const data = await res.json().catch(() => null);

   if (!res.ok) {
      throw new ApiError(
         data?.message ?? `Request failed (${res.status})`,
         res.status,
         data
      );
   }

   return data;
}


/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

// current status => decisions Maxima can make on this page.
// Everything after acceptance happens in Progress Monitoring.
const NEXT = {
   'Referred': ['Accepted by Maxima', 'Rejected'],
};

const BADGE_CLASS = {
   'Referred': 'referralBadgePending',
   'Accepted by Maxima': 'referralBadgeAccepted',
   'Training Started': 'referralBadgeTraining',
   'Completed': 'referralBadgeCompleted',
   'Rejected': 'referralBadgeRejected',
   'Dropped': 'referralBadgeRejected',
};

// Same wording as the Enrollees page
const STATUS_LABEL = {
   'Accepted by Maxima': 'Accepted',
   'Training Started': 'Enrolled',
};

// Program registration status from the API
const VALIDITY = {
   valid: { label: 'Valid', className: 'referralBadgeValid' },
   expiring: { label: 'Expiring soon', className: 'referralBadgeExpiring' },
   expired: { label: 'Registration expired', className: 'referralBadgeExpired' },
};

const FILTERS = [
   { value: '', label: 'All' },
   { value: 'pending', label: 'Pending' },
   { value: 'approved', label: 'Approved' },
   { value: 'rejected', label: 'Rejected' },
];

const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZE = 10;

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function fullName(osy) {
   if (!osy) return '—';

   return [osy.first_name, osy.middle_name, osy.last_name]
      .filter(Boolean)
      .join(' ');
}

function initials(osy) {
   if (!osy) return '?';

   const letters = `${osy.first_name?.[0] ?? ''}${osy.last_name?.[0] ?? ''}`;
   return letters.toUpperCase() || '?';
}

function programName(program) {
   return program?.title ?? program?.name ?? '—';
}

function formatDate(value) {
   const date = value ? new Date(value) : null;
   if (!date || Number.isNaN(date.getTime())) return '—';

   return date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
   });
}

// Date only (Y-m-d), no timezone shift
function formatProgramDate(value) {
   if (!value) return '—';

   const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
   if (Number.isNaN(date.getTime())) return '—';

   return date.toLocaleDateString('en-PH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
   });
}

// Age in whole years, worked out from the birthdate (never stored, so it never goes stale)
function calcAge(birthdate) {
   if (!birthdate) return null;

   const birth = new Date(`${String(birthdate).slice(0, 10)}T00:00:00`);
   if (Number.isNaN(birth.getTime())) return null;

   const today = new Date();
   let age = today.getFullYear() - birth.getFullYear();
   const beforeBirthday =
      today.getMonth() < birth.getMonth() ||
      (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());

   if (beforeBirthday) age -= 1;
   return age >= 0 ? age : null;
}

function formatAge(birthdate) {
   const age = calcAge(birthdate);
   if (age === null) return '';
   return `${age} ${age === 1 ? 'year' : 'years'} old`;
}

function formatDuration(program) {
   const days = program?.duration_days;
   const hours = program?.duration_hours;

   if (!days && !hours) return '—';
   if (days && hours) return `${days} days (${hours} hrs)`;
   return days ? `${days} days` : `${hours} hrs`;
}


/* -------------------------------------------------------------------------- */
/* Small components                                                           */
/* -------------------------------------------------------------------------- */

function StatCard({ variant, number, label, note }) {
   return (
      <div className={`referralStat referralStat${variant}`}>
         <span className='referralStatNumber'>{number}</span>
         <span className='referralStatLabel'>{label}</span>
         <span className='referralStatNote'>{note}</span>
      </div>
   );
}

function StatusBadge({ status }) {
   return (
      <span className={`referralBadge ${BADGE_CLASS[status] ?? ''}`}>
         {STATUS_LABEL[status] ?? status}
      </span>
   );
}

function Detail({ label, value }) {
   return (
      <div className='referralDetailItem'>
         <dt className='referralDetailLabel'>{label}</dt>
         <dd className='referralDetailValue'>{value || '—'}</dd>
      </div>
   );
}

function ReferralRow({ referral, onOpen }) {
   const canReview = Boolean(NEXT[referral.status]);
   const age = calcAge(referral.osy_profile?.birthdate);
   const program = referral.training_program;
   const validity = VALIDITY[program?.validity_status];

   return (
      <tr>
         <td>
            <div className='referralOsyCell'>
               <span className='referralAvatar'>
                  {initials(referral.osy_profile)}
               </span>

               <div>
                  <div className='referralOsyName'>
                     {fullName(referral.osy_profile)}
                  </div>
                  <div className='referralOsySub'>
                     {[age !== null ? `${age} yrs old` : null, referral.osy_profile?.address]
                        .filter(Boolean)
                        .join(' · ')}
                  </div>
               </div>
            </div>
         </td>

         <td>
            <div className='referralProgramCell'>
               <span className='referralProgramName'>{programName(program)}</span>
               {program?.sector && (
                  <span className='referralProgramSub'>{program.sector}</span>
               )}
               {validity && program?.validity_status !== 'valid' && (
                  <span className={`referralBadge ${validity.className}`}>
                     {validity.label}
                  </span>
               )}
            </div>
         </td>
         <td>{referral.referrer?.name ?? '—'}</td>
         <td>{formatDate(referral.created_at)}</td>

         <td>
            <StatusBadge status={referral.status} />
         </td>

         <td className='referralActionCell'>
            <button
               type='button'
               className={`referralBtn referralBtnSm ${canReview ? 'referralBtnPrimary' : 'referralBtnGhost'}`}
               onClick={() => onOpen(referral)}
            >
               {canReview ? 'Review' : 'View'}
            </button>
         </td>
      </tr>
   );
}


/* -------------------------------------------------------------------------- */
/* Review modal (does not close when clicking outside)                        */
/* -------------------------------------------------------------------------- */

function ReferralModal({
   referral,
   remarks,
   onRemarksChange,
   saving,
   pendingStatus,
   error,
   onClose,
   onAction,
}) {
   // "Rejected" goes first so the main (primary) action sits on the far right
   const actions = [...(NEXT[referral.status] ?? [])].sort(
      (a, b) => (b === 'Rejected' ? 1 : 0) - (a === 'Rejected' ? 1 : 0)
   );
   const osy = referral.osy_profile;
   const program = referral.training_program;
   const programFull = program?.slots_left === 0;
   const programExpired = program?.validity_status === 'expired';
   const validity = VALIDITY[program?.validity_status];

   // Escape closes the modal (onClose ignores it while saving).
   useEffect(() => {
      function handleKeyDown(e) {
         if (e.key === 'Escape') onClose();
      }

      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
   }, [onClose]);

   // Lock the page behind the modal while it is open
   useEffect(() => {
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      return () => {
         document.body.style.overflow = previousOverflow;
      };
   }, []);

   return (
      <div className='referralModalOverlay'>
         <div
            className='referralModal'
            role='dialog'
            aria-modal='true'
            aria-labelledby='referralModalTitle'
         >

            {/* Header */}
            <div className='referralModalHeader'>
               <div className='referralOsyCell'>
                  <span className='referralAvatar referralAvatarLarge'>
                     {initials(osy)}
                  </span>

                  <div>
                     <h2 id='referralModalTitle' className='referralModalTitle'>
                        {fullName(osy)}
                     </h2>
                     <p className='referralModalSub'>
                        Referred {formatDate(referral.created_at)}
                     </p>
                  </div>
               </div>

               <div className='referralModalHeaderRight'>
                  <StatusBadge status={referral.status} />

                  <button
                     type='button'
                     className='referralModalClose'
                     onClick={onClose}
                     disabled={saving}
                     aria-label='Close'
                  >
                     ✕
                  </button>
               </div>
            </div>

            {/* Body */}
            <div className='referralModalBody'>

               {/* Details */}
               <div className='referralSection'>
                  <span className='referralSectionTitle'>Referral details</span>

                  <dl className='referralDetailGrid'>
                     <Detail
                        label='Program'
                        value={programName(program)}
                     />
                     <Detail
                        label='Referred by'
                        value={referral.referrer?.name}
                     />
                     <Detail
                        label='Age'
                        value={formatAge(osy?.birthdate)}
                     />
                     <Detail
                        label='Birthdate'
                        value={osy?.birthdate ? formatProgramDate(osy.birthdate) : ''}
                     />
                     <Detail
                        label='Address'
                        value={osy?.address}
                     />
                     <Detail
                        label='Contact number'
                        value={osy?.contact_number}
                     />
                     <Detail
                        label='Preferred career'
                        value={osy?.preferred_career}
                     />
                     <Detail
                        label='Reviewed by'
                        value={referral.reviewer?.name}
                     />
                  </dl>
               </div>

               {/* Program details */}
               <div className='referralSection'>
                  <span className='referralSectionTitle'>Training program</span>

                  {programExpired && actions.includes('Accepted by Maxima') && (
                     <div className='referralRegNotice' role='status'>
                        The TESDA registration of this program has expired, so this referral cannot
                        be accepted. You can still reject it.
                     </div>
                  )}

                  <dl className='referralDetailGrid'>
                     <Detail
                        label='Sector'
                        value={program?.sector}
                     />
                     <Detail
                        label='Schedule'
                        value={program?.schedule}
                     />
                     <Detail
                        label='Training duration'
                        value={formatDuration(program)}
                     />
                     <Detail
                        label='Slots left'
                        value={program ? `${program.slots_left} of ${program.slots}` : ''}
                     />
                     <Detail
                        label='CTPR number'
                        value={program?.ctpr_number}
                     />
                     <Detail
                        label='Date issued'
                        value={formatProgramDate(program?.date_issued)}
                     />
                     <Detail
                        label='Valid until'
                        value={
                           <>
                              {formatProgramDate(program?.valid_until)}
                              {validity && (
                                 <span className={`referralBadge referralBadgeInline ${validity.className}`}>
                                    {validity.label}
                                 </span>
                              )}
                           </>
                        }
                     />
                  </dl>
               </div>

               {/* Previous remarks */}
               {referral.remarks && (
                  <div className='referralSection'>
                     <span className='referralSectionTitle'>Previous remarks</span>

                     <div className='referralRemarksBox'>
                        <p>{referral.remarks}</p>
                     </div>
                  </div>
               )}

               {/* Review decision */}
               {actions.length > 0 && (
                  <div className='referralSection'>
                     <span className='referralSectionTitle'>Your review</span>

                     <div className='referralField'>
                        <label className='referralLabel' htmlFor='referralRemarks'>
                           Remarks{' '}
                           <span className='referralHint'>(required if rejecting)</span>
                        </label>

                        <textarea
                           id='referralRemarks'
                           className='referralTextarea'
                           rows={3}
                           maxLength={1000}
                           placeholder='Add a note about your decision'
                           value={remarks}
                           onChange={(e) => onRemarksChange(e.target.value)}
                           disabled={saving}
                        />
                     </div>
                  </div>
               )}

               {programFull && actions.includes('Accepted by Maxima') && (
                  <div className='referralFormError' role='alert'>
                     This program has no slots left. Add more slots in Program Management to accept this referral.
                  </div>
               )}

               {error && (
                  <div className='referralFormError' role='alert'>
                     {error}
                  </div>
               )}

            </div>

            {/* Footer */}
            <div className='referralModalFooter'>
               <button
                  type='button'
                  className='referralBtn referralBtnGhost'
                  onClick={onClose}
                  disabled={saving}
               >
                  Close
               </button>

               {actions.map((status) => (
                  <button
                     key={status}
                     type='button'
                     className={`referralBtn ${status === 'Rejected' ? 'referralBtnDanger' : 'referralBtnPrimary'}`}
                     onClick={() => onAction(status)}
                     disabled={saving || (status !== 'Rejected' && (programFull || programExpired))}
                     >
                     {saving && pendingStatus === status
                        ? 'Saving…'
                        : status === 'Rejected'
                           ? 'Reject'
                           : 'Accept'}
                  </button>
               ))}
            </div>

         </div>
      </div>
   );
}


/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

function MaximaReferrals() {
   // List
   const [referrals, setReferrals] = useState([]);
   const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0 });
   const [filter, setFilter] = useState('');
   const [search, setSearch] = useState('');
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState('');
   const [page, setPage] = useState(1);
   const panelRef = useRef(null);

   // Review modal
   const [selected, setSelected] = useState(null);
   const [remarks, setRemarks] = useState('');
   const [saving, setSaving] = useState(false);
   const [pendingStatus, setPendingStatus] = useState(null);
   const [actionError, setActionError] = useState('');

   // Only the newest request may update the page (older responses are ignored)
   const latestRequest = useRef(0);

   const total = counts.pending + counts.approved + counts.rejected;
   const filterCounts = { '': total, ...counts };

   // Pagination
   const totalPages = Math.max(1, Math.ceil(referrals.length / PAGE_SIZE));
   const currentPage = Math.min(page, totalPages);
   const pageStart = (currentPage - 1) * PAGE_SIZE;
   const pageItems = referrals.slice(pageStart, pageStart + PAGE_SIZE);
   const pageEnd = pageStart + pageItems.length;

   // Back to page 1 when the search or filter changes
   useEffect(() => {
      setPage(1);
   }, [filter, search]);

   function changePage(next) {
      setPage(next);
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
   }

   /* ---- data loading ---- */

   async function loadReferrals() {
      const requestId = ++latestRequest.current;

      try {
         const params = new URLSearchParams();
         const term = search.trim();
         if (filter) params.append('status', filter);
         if (term) params.append('search', term);

         const data = await apiFetch(`/api/maxima/referrals?${params}`);
         if (requestId !== latestRequest.current) return;

         setReferrals(data.referrals);
         setCounts(data.counts);
         setError('');
      } catch (err) {
         if (requestId !== latestRequest.current) return;

         setError(
            err.status === 403
               ? 'You do not have permission to view referrals.'
               : 'Could not load referrals.'
         );
      } finally {
         if (requestId === latestRequest.current) setLoading(false);
      }
   }

   // Reload when the filter changes, and (debounced) while typing in search
   useEffect(() => {
      const timer = setTimeout(loadReferrals, SEARCH_DEBOUNCE_MS);
      return () => clearTimeout(timer);
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [filter, search]);

   /* ---- modal actions ---- */

   function openReferral(referral) {
      setSelected(referral);
      setRemarks('');
      setActionError('');
      setPendingStatus(null);
   }

   const closeReferral = useCallback(() => {
      if (saving) return;

      setSelected(null);
      setRemarks('');
      setActionError('');
      setPendingStatus(null);
   }, [saving]);

   async function updateStatus(status) {
      if (status === 'Rejected' && !remarks.trim()) {
         setActionError('Enter a reason before rejecting this referral.');
         return;
      }

      try {
         setSaving(true);
         setPendingStatus(status);
         setActionError('');

         await apiFetch(`/api/maxima/referrals/${selected.id}/status`, {
            method: 'PATCH',
            body: { status, remarks: remarks.trim() },
         });

         setSelected(null);
         setRemarks('');
         await loadReferrals();
      } catch (err) {
         setActionError(err.message || 'Could not update this referral.');
      } finally {
         setSaving(false);
         setPendingStatus(null);
      }
   }

   /* ---- render ---- */

   return (
      <>
         <div className='maximaDashboardBody'>

            <MaximaSideBar />

            <div className='maximaReferralMainDiv'>

               <div className='maximaReferralMainDivTop'>
                  <h1>REFERRAL REQUEST</h1>
                  <p>Accept or reject OSY referral requests. Accepted referrals move to Progress Monitoring.</p>
               </div>

               <div className='maximaReferralMainDivBot'>
                  <div className='referralContent'>

                     {/* Summary cards */}
                     <div className='referralStats'>
                        <StatCard
                           variant='Pending'
                           number={counts.pending}
                           label='Pending'
                           note='Waiting for a decision'
                        />
                        <StatCard
                           variant='Approved'
                           number={counts.approved}
                           label='Approved'
                           note='Accepted and moved to Progress Monitoring'
                        />
                        <StatCard
                           variant='Rejected'
                           number={counts.rejected}
                           label='Rejected'
                           note='Declined or dropped referrals'
                        />
                     </div>

                     {/* Search, filters, and table */}
                     <div className='referralPanel' ref={panelRef}>

                        <div className='referralToolbar'>
                           <div className='referralSearch'>
                              <svg
                                 className='referralSearchIcon'
                                 viewBox='0 0 20 20'
                                 width='16'
                                 height='16'
                                 aria-hidden='true'
                              >
                                 <circle
                                    cx='9'
                                    cy='9'
                                    r='6'
                                    fill='none'
                                    stroke='currentColor'
                                    strokeWidth='1.8'
                                 />
                                 <path
                                    d='M14 14l4 4'
                                    stroke='currentColor'
                                    strokeWidth='1.8'
                                    strokeLinecap='round'
                                 />
                              </svg>

                              <input
                                 type='text'
                                 className='referralSearchInput'
                                 placeholder='Search by OSY name'
                                 aria-label='Search referrals by OSY name'
                                 value={search}
                                 onChange={(e) => setSearch(e.target.value)}
                              />
                           </div>

                           <div
                              className='referralFilters'
                              role='group'
                              aria-label='Filter by status'
                           >
                              {FILTERS.map(({ value, label }) => (
                                 <button
                                    key={label}
                                    type='button'
                                    className={`referralFilterBtn ${filter === value ? 'referralFilterBtnActive' : ''}`}
                                    aria-pressed={filter === value}
                                    onClick={() => setFilter(value)}
                                 >
                                    {label}
                                    <span className='referralFilterCount'>
                                       {filterCounts[value]}
                                    </span>
                                 </button>
                              ))}
                           </div>
                        </div>

                        {/* Full-page loading only on the first load, so the table
                            does not disappear while the user is typing */}
                        {loading && referrals.length === 0 && (
                           <div className='referralState'>Loading referrals…</div>
                        )}

                        {error && (
                           <div className='referralState referralStateError' role='alert'>
                              {error}
                           </div>
                        )}

                        {!loading && !error && referrals.length === 0 && (
                           <div className='referralState'>
                              <strong>No referrals found</strong>
                              <span>Try a different name or status filter.</span>
                           </div>
                        )}

                        {referrals.length > 0 && (
                           <>
                           <div className='referralTableWrap'>
                              <table className='referralTable'>
                                 <thead>
                                    <tr>
                                       <th scope='col'>OSY</th>
                                       <th scope='col'>Program</th>
                                       <th scope='col'>Referred by</th>
                                       <th scope='col'>Date</th>
                                       <th scope='col'>Status</th>
                                       <th scope='col' aria-label='Actions'></th>
                                    </tr>
                                 </thead>

                                 <tbody>
                                    {pageItems.map((referral) => (
                                       <ReferralRow
                                          key={referral.id}
                                          referral={referral}
                                          onOpen={openReferral}
                                       />
                                    ))}
                                 </tbody>
                              </table>
                           </div>

                           {/* Pager */}
                           <div className='referralPager'>
                              <span className='referralPagerInfo'>
                                 Showing {pageStart + 1}-{pageEnd} of {referrals.length}
                              </span>

                              <div className='referralPagerBtns'>
                                 <button
                                    type='button'
                                    className='referralPagerBtn'
                                    disabled={currentPage === 1}
                                    onClick={() => changePage(currentPage - 1)}
                                 >
                                    Previous
                                 </button>
                                 <span className='referralPagerInfo'>
                                    Page {currentPage} of {totalPages}
                                 </span>
                                 <button
                                    type='button'
                                    className='referralPagerBtn'
                                    disabled={currentPage === totalPages}
                                    onClick={() => changePage(currentPage + 1)}
                                 >
                                    Next
                                 </button>
                              </div>
                           </div>
                           </>
                        )}

                     </div>
                  </div>
               </div>

            </div>

            {selected && (
               <ReferralModal
                  referral={selected}
                  remarks={remarks}
                  onRemarksChange={setRemarks}
                  saving={saving}
                  pendingStatus={pendingStatus}
                  error={actionError}
                  onClose={closeReferral}
                  onAction={updateStatus}
               />
            )}

         </div>
      </>
   );
}

export default MaximaReferrals;