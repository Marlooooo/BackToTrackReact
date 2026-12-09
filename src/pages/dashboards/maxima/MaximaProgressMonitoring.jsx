import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import MaximaSideBar from '../../../components/maximaSideBar';
import './MaximaProgressMonitoring.css';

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

async function apiGet(url) {
   const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      credentials: 'include',
   });
   const data = await res.json().catch(() => null);
   if (!res.ok) throw new Error(data?.message ?? 'Could not load the data.');
   return data;
}

async function apiSend(url, method, body) {
   await ensureCsrfCookie();
   const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: {
         Accept: 'application/json',
         'Content-Type': 'application/json',
         'X-XSRF-TOKEN': getCookie('XSRF-TOKEN'),
      },
      body: body ? JSON.stringify(body) : undefined,
   });
   const data = await res.json().catch(() => null);
   if (!res.ok) {
      const firstError = data?.errors ? Object.values(data.errors)[0]?.[0] : null;
      throw new Error(firstError ?? data?.message ?? 'Something went wrong.');
   }
   return data;
}

/* ------------------------------------------------------------------ */
/* Constants + formatting                                              */
/* ------------------------------------------------------------------ */
const STATUS_DOT = {
   'Accepted by Maxima': 'pmDotAwaiting',
   'Training Started': 'pmDotOngoing',
   Completed: 'pmDotCompleted',
   Dropped: 'pmDotDropped',
};

const STATUS_LABEL = {
   'Accepted by Maxima': 'Awaiting start',
   'Training Started': 'Ongoing',
   Completed: 'Completed',
   Dropped: 'Dropped',
};

const ATTENDANCE_CLASS = {
   present: 'pmBadgeGood',
   late: 'pmBadgeWarn',
   absent: 'pmBadgeBad',
   excused: '',
};

const CONCERN_CLASS = {
   pending: 'pmBadgeWarn',
   reviewed: 'pmBadgeGood',
   resolved: '',
};

const CONDUCT = [
   ['excellent', 'Excellent'],
   ['good', 'Good'],
   ['fair', 'Fair'],
   ['needs_improvement', 'Needs improvement'],
];

const CONDUCT_CLASS = {
   excellent: 'pmBadgeGood',
   good: 'pmBadgeGood',
   fair: 'pmBadgeWarn',
   needs_improvement: 'pmBadgeBad',
};

function scorePercent(a) {
   return a.max_score > 0 ? Math.round((a.score / a.max_score) * 1000) / 10 : null;
}

const DROP_REASONS = [
   ['transport', 'Transportation problem'],
   ['work', 'Needs to work'],
   ['family', 'Family reasons'],
   ['health', 'Health reasons'],
   ['lost_interest', 'Lost interest'],
   ['other', 'Other'],
];

const AFTER_TRAINING = [
   ['employed', 'Employed'],
   ['self_employed', 'Self-employed'],
   ['further_training', 'Continuing to further training'],
   ['looking_for_work', 'Looking for work'],
   ['other', 'Other'],
];

const FILTERS = [
   ['', 'All'],
   ['Training Started', 'Ongoing'],
   ['attention', 'Needs follow-up'],
   ['Completed', 'Completed'],
   ['Dropped', 'Dropped'],
];

const EMPTY_COUNTS = { accepted: 0, ongoing: 0, completed: 0, dropped: 0, needs_attention: 0 };

const PAGE_SIZE = 10;

// Attendance Concerns sits right beside Attendance
const MANAGE_TABS = [
   ['overview', 'Overview'],
   ['attendance', 'Attendance'],
   ['concerns', 'Attendance Concerns'],
   ['assessments', 'Assessments'],
   ['conduct', 'Conduct'],
   ['notes', 'Notes'],
   ['documents', 'Documents'],
];

// Program registration status from the API
const VALIDITY = {
   valid: { label: 'Valid', className: 'pmBadgeGood' },
   expiring: { label: 'Expiring soon', className: 'pmBadgeWarn' },
   expired: { label: 'Registration expired', className: 'pmBadgeBad' },
};

function labelOf(list, value) {
   return list.find(([key]) => key === value)?.[1] ?? '—';
}

function nz(value) {
   return value === '' || value === undefined ? null : value;
}

function todayLocal() {
   const d = new Date();
   const month = String(d.getMonth() + 1).padStart(2, '0');
   const day = String(d.getDate()).padStart(2, '0');
   return `${d.getFullYear()}-${month}-${day}`;
}

// End date after N class days, counting the start date as day 1 when it is a class day
function suggestEndDate(startDate, length, classDays) {
   if (!startDate || !length || !classDays?.length) return '';
   const keys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
   const date = new Date(`${String(startDate).slice(0, 10)}T00:00:00`);
   if (Number.isNaN(date.getTime())) return '';
   let counted = 0;
   for (let i = 0; i < 3650; i++) {
      if (classDays.includes(keys[date.getDay()])) counted++;
      if (counted >= length) break;
      date.setDate(date.getDate() + 1);
   }
   const month = String(date.getMonth() + 1).padStart(2, '0');
   const day = String(date.getDate()).padStart(2, '0');
   return `${date.getFullYear()}-${month}-${day}`;
}

function formatDate(value) {
   if (!value) return '—';
   const date = new Date(value);
   if (Number.isNaN(date.getTime())) return '—';
   return date.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

// Date only (Y-m-d), no timezone shift
function formatProgramDate(value) {
   if (!value) return '—';
   const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
   if (Number.isNaN(date.getTime())) return '—';
   return date.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDuration(program) {
   const days = program?.duration_days;
   const hours = program?.duration_hours;
   if (!days && !hours) return '—';
   if (days && hours) return `${days} days (${hours} hrs)`;
   return days ? `${days} days` : `${hours} hrs`;
}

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

function formatPercent(value) {
   if (value === null || value === undefined || value === '') return '—';
   return `${Math.round(Number(value) * 10) / 10}%`;
}

function fullName(profile) {
   if (!profile) return 'N/A';
   return [profile.first_name, profile.middle_name, profile.last_name].filter(Boolean).join(' ');
}

function initials(profile) {
   if (!profile) return '?';
   return `${profile.first_name?.[0] ?? ''}${profile.last_name?.[0] ?? ''}`.toUpperCase() || '?';
}

function rateClass(rate) {
   if (rate === null || rate === undefined) return 'pmMuted';
   if (rate >= 90) return 'pmRateGood';   
   if (rate >= 75) return 'pmRateWarn';
   return 'pmRateLow';
}

function trainingDayLabel(row) {
   const s = row.summary;
   if (row.status === 'Training Started' && s.training_day) {
      return s.training_length ? `Day ${s.training_day} of ${s.training_length}` : `Day ${s.training_day}`;
   }
   if (row.status === 'Completed' || row.status === 'Dropped') {
      return `Ended ${formatDate(row.training_end_date)}`;
   }
   if (row.status === 'Accepted by Maxima') return 'Not started';
   return '—';
}

function progressPercent(row) {
   if (row.status === 'Completed') return 100;
   if (row.status === 'Training Started' && row.summary.training_day && row.summary.training_length) {
      return Math.min(100, Math.round((row.summary.training_day / row.summary.training_length) * 100));
   }
   return 0;
}

// Default, program-specific or added for one OSY
function requirementKind(doc) {
   if (doc.is_default) return 'Default';
   if (doc.is_program_requirement) return 'Program';
   return 'Custom';
}

// Extra alert for an ongoing training whose program registration expired
function registrationAlerts(detail) {
   return detail.status === 'Training Started' && detail.training_program?.validity_status === 'expired'
      ? ['The TESDA registration of this program has expired']
      : [];
}

/* ------------------------------------------------------------------ */
/* Small shared pieces                                                 */
/* ------------------------------------------------------------------ */
function useForm(initial) {
   const [values, setValues] = useState(initial);
   const bind = (key) => ({
      value: values[key] ?? '',
      onChange: (e) => setValues((prev) => ({ ...prev, [key]: e.target.value })),
   });
   return [values, bind, setValues];
}

function clean(values) {
   return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, nz(value)]));
}

function Field({ label, children }) {
   return (
      <label className="pmField">
         <span>{label}</span>
         {children}
      </label>
   );
}

function FormShell({ title, submitLabel, onSubmit, onCancel, danger, children }) {
   const [busy, setBusy] = useState(false);

   async function handle(e) {
      e.preventDefault();
      setBusy(true);
      await onSubmit();
      setBusy(false);
   }

   return (
      <form className="pmForm" onSubmit={handle}>
         <h3 className="pmFormTitle">{title}</h3>
         {children}
         <div className="pmFormActions">
            <button type="button" className="pmBtnGhost" onClick={onCancel}>Cancel</button>
            <button type="submit" className={danger ? 'pmBtnDanger' : 'pmBtnPrimary'} disabled={busy}>
               {busy ? 'Saving...' : submitLabel}
            </button>
         </div>
      </form>
   );
}

function StatusTag({ status }) {
   return (
      <span className="pmStatus">
         <i className={`pmDot ${STATUS_DOT[status] ?? ''}`} />
         {STATUS_LABEL[status] ?? status}
      </span>
   );
}

// Program registration badge (valid is hidden unless showValid is set)
function RegistrationBadge({ program, className = '', showValid = false }) {
   const validity = VALIDITY[program?.validity_status];
   if (!validity) return null;
   if (program.validity_status === 'valid' && !showValid) return null;
   return <span className={`pmBadge ${validity.className} ${className}`}>{validity.label}</span>;
}

function ProgressBar({ row }) {
   if (row.status === 'Dropped') {
      return <span className="pmMuted">Dropped {formatDate(row.training_end_date)}</span>;
   }
   const pct = progressPercent(row);
   return (
      <div className="pmProgress">
         <div className="pmProgressTrack">
            <div
               className={`pmProgressFill ${row.status === 'Completed' ? 'pmProgressDone' : ''}`}
               style={{ width: `${pct}%` }}
            />
         </div>
         <span className="pmProgressLabel">{trainingDayLabel(row)}</span>
      </div>
   );
}

function AlertList({ alerts }) {
   if (!alerts?.length) return null;
   return (
      <div className="pmAlertList">
         {alerts.map((alert) => (
            <div className="pmAlert pmAlertWarn" key={alert}>
               <span className="material-symbols-outlined">flag</span>
               {alert}
            </div>
         ))}
      </div>
   );
}

function DetailsGrid({ detail }) {
   const program = detail.training_program;

   return (
      <div className="pmInfoGrid">
         <div className="pmInfoItem"><span>Program</span><strong>{program?.name ?? '—'}</strong></div>
         <div className="pmInfoItem"><span>Sector</span><strong>{program?.sector || '—'}</strong></div>
         <div className="pmInfoItem"><span>Training duration</span><strong>{formatDuration(program)}</strong></div>
         <div className="pmInfoItem"><span>CTPR number</span><strong>{program?.ctpr_number || '—'}</strong></div>
         <div className="pmInfoItem"><span>Schedule</span><strong>{program?.schedule || '—'}</strong></div>
         <div className="pmInfoItem">
            <span>Registration valid until</span>
            <strong>
               {formatProgramDate(program?.valid_until)}
               <RegistrationBadge program={program} className="pmRegInline" showValid />
            </strong>
         </div>
         <div className="pmInfoItem"><span>Batch / class</span><strong>{detail.batch_name || '—'}</strong></div>
         <div className="pmInfoItem"><span>Venue</span><strong>{detail.venue || '—'}</strong></div>
         <div className="pmInfoItem"><span>Trainer</span><strong>{detail.trainer_name || '—'}</strong></div>
         <div className="pmInfoItem"><span>Start date</span><strong>{formatDate(detail.started_on)}</strong></div>
         <div className="pmInfoItem"><span>Expected end</span><strong>{formatDate(detail.expected_end_date)}</strong></div>
         <div className="pmInfoItem"><span>Referred by</span><strong>{detail.referrer?.name ?? '—'}</strong></div>
         <div className="pmInfoItem"><span>Last update</span><strong>{formatDate(detail.summary.last_activity)}</strong></div>
      </div>
   );
}

function OutcomeBlock({ detail }) {
   if (detail.status === 'Completed') {
      return (
         <>
            <div className="pmSectionBar"><span className="pmSectionTitle">Outcome</span></div>
            <div className="pmInfoGrid">
               <div className="pmInfoItem"><span>Date completed</span><strong>{formatDate(detail.training_end_date)}</strong></div>
               <div className="pmInfoItem">
                  <span>After training</span>
                  <strong>
                     {detail.after_training_status ? labelOf(AFTER_TRAINING, detail.after_training_status) : '—'}
                     {detail.after_training_note ? ` · ${detail.after_training_note}` : ''}
                  </strong>
               </div>
            </div>
            {detail.outcome_remarks && <p className="pmCardText">{detail.outcome_remarks}</p>}
         </>
      );
   }
   if (detail.status === 'Dropped') {
      return (
         <>
            <div className="pmSectionBar"><span className="pmSectionTitle">Outcome</span></div>
            <div className="pmInfoGrid">
               <div className="pmInfoItem"><span>Date dropped</span><strong>{formatDate(detail.training_end_date)}</strong></div>
               <div className="pmInfoItem"><span>Reason</span><strong>{labelOf(DROP_REASONS, detail.drop_reason)}</strong></div>
            </div>
            {detail.outcome_remarks && <p className="pmCardText">{detail.outcome_remarks}</p>}
         </>
      );
   }
   return null;
}

function HistoryBlock({ detail }) {
   return (
      <>
         <div className="pmSectionBar"><span className="pmSectionTitle">Status history</span></div>
         {detail.history?.length ? (
            <div className="pmTimeline">
               {[...detail.history].reverse().map((item, index) => (
                  <div className="pmTimelineItem" key={`${item.status}-${index}`}>
                     <span className="pmTimelineDot" />
                     <div>
                        <span className="pmTimelineStatus">{item.status}</span>
                        <span className="pmTimelineMeta">
                           {formatDateTime(item.created_at)}{item.changed_by ? ` · ${item.changed_by}` : ''}
                        </span>
                        {item.remarks && <span className="pmTimelineRemarks">{item.remarks}</span>}
                     </div>
                  </div>
               ))}
            </div>
         ) : (
            <div className="pmEmptyBlock">No status history yet.</div>
         )}
      </>
   );
}

/* ------------------------------------------------------------------ */
/* Shared read-only lists (used by Monitor mode and Manage tabs)       */
/* ------------------------------------------------------------------ */
function AssessmentTable({ items, onDelete }) {
   if (!items.length) return <div className="pmEmptyBlock">No assessments recorded yet.</div>;
   return (
      <div className="pmTableWrap pmMiniWrap">
         <table className="pmTable pmMiniTable">
            <thead>
               <tr><th>Date</th><th>Assessment</th><th>Score</th><th>Remarks</th>{onDelete && <th></th>}</tr>
            </thead>
            <tbody>
               {items.map((a) => (
                  <tr key={a.id}>
                     <td>{formatDate(a.assessed_on)}</td>
                     <td>{a.title}</td>
                     <td>{a.score}/{a.max_score} ({formatPercent(scorePercent(a))})</td>
                     <td>{a.remarks || '—'}</td>
                     {onDelete && (
                        <td>
                           <button className="pmIconBtn pmIconBtnDanger" onClick={() => onDelete(a)} aria-label="Delete assessment">
                              <span className="material-symbols-outlined">delete</span>
                           </button>
                        </td>
                     )}
                  </tr>
               ))}
            </tbody>
         </table>
      </div>
   );
}

function ConductList({ items, onDelete }) {
   if (!items.length) return <div className="pmEmptyBlock">No conduct remarks recorded yet.</div>;
   return (
      <div className="pmCardList">
         {items.map((c) => (
            <div className="pmCard" key={c.id}>
               <div className="pmCardTop">
                  <div>
                     <span className={`pmBadge ${CONDUCT_CLASS[c.rating]}`}>{labelOf(CONDUCT, c.rating)}</span>
                     <span className="pmCardMeta">{formatDate(c.recorded_on)}</span>
                  </div>
                  {onDelete && (
                     <button className="pmIconBtn pmIconBtnDanger" onClick={() => onDelete(c)} aria-label="Delete conduct remark">
                        <span className="material-symbols-outlined">delete</span>
                     </button>
                  )}
               </div>
               {c.remarks && <p className="pmCardText">{c.remarks}</p>}
            </div>
         ))}
      </div>
   );
}

function ConcernList({ items, onDelete, highlightId }) {
   if (!items.length) return <div className="pmEmptyBlock">No attendance concerns raised for this OSY.</div>;
   return (
      <div className="pmCardList">
         {items.map((concern) => (
            <div
               className={`pmCard ${highlightId === concern.id ? 'pmCardHighlight' : ''}`}
               id={`pmConcern-${concern.id}`}
               key={concern.id}
            >
               <div className="pmCardTop">
                  <span className="pmCardMeta">
                     by {concern.submitter?.name ?? 'Unknown'} · {formatDate(concern.created_at)}
                  </span>
                  <div className="pmCardActions">
                     <span className={`pmBadge ${CONCERN_CLASS[concern.status] ?? ''}`}>{concern.status}</span>
                     {onDelete && concern.status === 'pending' && (
                        <button className="pmIconBtn pmIconBtnDanger" onClick={() => onDelete(concern)} aria-label="Delete attendance concern">
                           <span className="material-symbols-outlined">delete</span>
                        </button>
                     )}
                  </div>
               </div>
               <p className="pmCardText">{concern.description}</p>
               {concern.reason_flow && (
                  <p className="pmReviewNote">
                     <strong>SK asked the OSY for a reason</strong> on {formatDate(concern.reason_flow.asked_at)}
                     {concern.reason_flow.replied_count > 0
                        ? ` · OSY replied (${concern.reason_flow.replied_count} of ${concern.reason_flow.asked_count} absences) on ${formatDate(concern.reason_flow.replied_at)}`
                        : ' · waiting for the OSY to reply'}
                  </p>
               )}
               {concern.review_remarks && (
                  <p className="pmReviewNote">
                     <strong>Action taken{concern.reviewer?.name ? ` (${concern.reviewer.name})` : ''}:</strong>{' '}
                     {concern.review_remarks}
                  </p>
               )}
            </div>
         ))}
      </div>
   );
}

function NoteList({ items }) {
   if (!items.length) return <div className="pmEmptyBlock">No notes yet.</div>;
   return (
      <div className="pmCardList">
         {items.map((note) => (
            <div className="pmCard" key={note.id}>
               <span className="pmCardMeta">
                  {note.user?.name ?? 'Unknown'} · {formatDateTime(note.created_at)}
               </span>
               <p className="pmCardText">{note.note}</p>
            </div>
         ))}
      </div>
   );
}

/* ------------------------------------------------------------------ */
/* MONITOR mode (read-only, same sections and order as the SK view)    */
/* ------------------------------------------------------------------ */
function MonitorView({ detail }) {
   const s = detail.summary;
   const records = detail.attendance ?? [];
   const documents = detail.documents ?? [];
   const concerns = detail.concerns ?? [];
   const notes = detail.notes ?? [];
   const programDays = detail.training_program?.duration_days;

   return (
      <div>
         <AlertList alerts={[...s.alerts, ...registrationAlerts(detail)]} />

         <div className="pmMetrics">
            <div className="pmMetric">
               <span className="pmMetricLabel">Training day</span>
               <span className="pmMetricValue pmMetricSmall">{trainingDayLabel(detail)}</span>
            </div>
            <div className="pmMetric">
               <span className="pmMetricLabel">Attendance rate</span>
               <span className="pmMetricValue">{formatPercent(s.attendance_rate)}</span>
            </div>
            <div className="pmMetric">
               <span className="pmMetricLabel">Absences</span>
               <span className="pmMetricValue">{s.absent}</span>
            </div>
            <div className="pmMetric">
               <span className="pmMetricLabel">Class days recorded</span>
               <span className="pmMetricValue">
                  {s.attendance_days}
                  {programDays ? ` / ${programDays}` : ''}
               </span>
            </div>
         </div>

         <div className="pmSectionBar"><span className="pmSectionTitle">Training details</span></div>
         <DetailsGrid detail={detail} />

         <OutcomeBlock detail={detail} />

         <div className="pmSectionBar pmSectionGap">
            <span className="pmSectionTitle">Attendance</span>
            <span className="pmMuted">
               {s.present} present · {s.late} late · {s.absent} absent · {s.excused} excused
            </span>
         </div>
         {records.length === 0 ? (
            <div className="pmEmptyBlock">No attendance recorded yet.</div>
         ) : (
            <div className="pmTableWrap pmMiniWrap">
               <table className="pmTable pmMiniTable">
                  <thead>
                     <tr><th>Date</th><th>Status</th><th>Remarks</th></tr>
                  </thead>
                  <tbody>
                     {records.map((record) => (
                        <tr key={record.id}>
                           <td>{formatDate(record.attendance_date)}</td>
                           <td><span className={`pmBadge ${ATTENDANCE_CLASS[record.status]}`}>{record.status}</span></td>
                           <td>{record.remarks || '—'}</td>
                        </tr>
                     ))}
                  </tbody>
               </table>
            </div>
         )}

         <div className="pmSectionBar pmSectionGap">
            <span className="pmSectionTitle">Attendance concerns</span>
            <span className="pmMuted">{concerns.length || 'None'}</span>
         </div>
         <ConcernList items={concerns} />

         <div className="pmSectionBar pmSectionGap">
            <span className="pmSectionTitle">Assessments</span>
            <span className="pmMuted">
               {s.assessment_count ? `Average ${formatPercent(s.assessment_average)}` : 'None yet'}
            </span>
         </div>
         <AssessmentTable items={detail.assessments ?? []} />

         <div className="pmSectionBar pmSectionGap">
            <span className="pmSectionTitle">Conduct</span>
            <span className="pmMuted">{s.conduct_rating ? `Latest: ${labelOf(CONDUCT, s.conduct_rating)}` : 'None yet'}</span>
         </div>
         <ConductList items={detail.conduct ?? []} />

         <div className="pmSectionBar pmSectionGap">
            <span className="pmSectionTitle">Notes</span>
            <span className="pmMuted">{notes.length || 'None'}</span>
         </div>
         <NoteList items={notes} />

         {/* Maxima-only: its own requirements checklist (SK does not see this) */}
         <div className="pmSectionBar pmSectionGap">
            <span className="pmSectionTitle">Requirements</span>
            <span className="pmMuted">{s.docs_received} of {s.docs_required} received</span>
         </div>
         <div className="pmCheckList">
            {documents.map((doc) => {
               const kind = requirementKind(doc);

               return (
                  <div className="pmCheckItem" key={doc.id}>
                     <span
                        className={`material-symbols-outlined ${
                           doc.status === 'received' ? 'pmCheckDone' : 'pmCheckOpen'
                        }`}
                     >
                        {doc.status === 'received'
                           ? 'check_circle'
                           : doc.status === 'not_applicable'
                           ? 'do_not_disturb_on'
                           : 'radio_button_unchecked'}
                     </span>
                     <span className="pmCheckName">
                        {doc.name}
                        <span className={`pmReqTag pmReqTag${kind}`}>{kind}</span>
                     </span>
                     <span className="pmMuted">
                        {doc.status === 'received'
                           ? `Received ${formatDate(doc.received_at)}`
                           : doc.status === 'not_applicable'
                           ? 'Not applicable'
                           : 'Pending'}
                     </span>
                  </div>
               );
            })}
         </div>

         <div className="pmSectionGap" />
         <HistoryBlock detail={detail} />
      </div>
   );
}

/* ------------------------------------------------------------------ */
/* MANAGE mode: forms                                                  */
/* ------------------------------------------------------------------ */
function DetailsForm({ detail, title, submitLabel, defaultStart, onSave, onCancel }) {
   const classDays = detail.summary.class_days ?? ['mon', 'tue', 'wed', 'thu', 'fri'];
   const programDays = detail.training_program?.duration_days;
   const startLocked = (detail.attendance?.length ?? 0) > 0;
   const [values, bind, setValues] = useForm({
      training_start_date: detail.training_start_date ?? detail.started_on ?? (defaultStart ? todayLocal() : ''),
      expected_end_date: detail.expected_end_date ?? (defaultStart ? suggestEndDate(todayLocal(), programDays, classDays) : ''),
      batch_name: detail.batch_name ?? '',
      venue: detail.venue ?? '',
      trainer_name: detail.trainer_name ?? '',
   });
   const programLength = formatDuration(detail.training_program);

   // Moving the start date moves the end date too, unless the end date was typed by hand
   function changeStart(value) {
      setValues((prev) => {
         const wasSuggested =
            !prev.expected_end_date ||
            prev.expected_end_date === suggestEndDate(prev.training_start_date, programDays, classDays);

         return {
            ...prev,
            training_start_date: value,
            expected_end_date: wasSuggested
               ? suggestEndDate(value, programDays, classDays)
               : prev.expected_end_date,
         };
      });
   }
   return (
      <FormShell title={title} submitLabel={submitLabel} onSubmit={() => onSave(clean(values))} onCancel={onCancel}>
         <div className="pmFormGrid">
            <Field label="Start date">
               <input
                  type="date"
                  disabled={startLocked}
                  value={values.training_start_date ?? ''}
                  onChange={(e) => changeStart(e.target.value)}
               />
            </Field>
            <Field label="Expected end date"><input type="date" {...bind('expected_end_date')} /></Field>
            <Field label="Batch / class name">
               <input type="text" placeholder="e.g. Batch 3 - Evening" {...bind('batch_name')} />
            </Field>
            <Field label="Venue"><input type="text" {...bind('venue')} /></Field>
            <Field label="Trainer"><input type="text" {...bind('trainer_name')} /></Field>
         </div>
         {detail.training_program?.schedule && (
            <p className="pmHint">Program schedule: {detail.training_program.schedule}</p>
         )}
         {programDays && (
            <p className="pmHint">
               Training duration: {programLength}. The end date is suggested from {programDays} class days and can be changed.
            </p>
         )}
         {startLocked && (
            <p className="pmHint">The start date is locked because attendance is already recorded.</p>
         )}

      </FormShell>
   );
}

function CompleteForm({ detail, title, submitLabel, onSave, onCancel }) {
   const [values, bind] = useForm({
      training_end_date: detail.training_end_date ?? todayLocal(),
      after_training_status: detail.after_training_status ?? '',
      after_training_note: detail.after_training_note ?? '',
      outcome_remarks: detail.outcome_remarks ?? '',
   });

   return (
      <FormShell title={title} submitLabel={submitLabel} onSubmit={() => onSave(clean(values))} onCancel={onCancel}>
         <div className="pmFormGrid">
            <Field label="Date completed"><input type="date" max={todayLocal()} {...bind('training_end_date')} /></Field>
            <Field label="After training (optional)">
               <select {...bind('after_training_status')}>
                  <option value="">Not yet known</option>
                  {AFTER_TRAINING.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
               </select>
            </Field>
            <Field label="Where / details (optional)">
               <input type="text" placeholder="e.g. employer or school name" {...bind('after_training_note')} />
            </Field>
         </div>
         <Field label="Remarks (optional)">
            <textarea rows="2" {...bind('outcome_remarks')} />
         </Field>
      </FormShell>
   );
}

function DropForm({ detail, title, submitLabel, onSave, onCancel }) {
   const [values, bind] = useForm({
      training_end_date: detail.training_end_date ?? todayLocal(),
      drop_reason: detail.drop_reason ?? '',
      outcome_remarks: detail.outcome_remarks ?? '',
   });

   return (
      <FormShell title={title} submitLabel={submitLabel} danger onSubmit={() => onSave(clean(values))} onCancel={onCancel}>
         <div className="pmFormGrid">
            <Field label="Date dropped"><input type="date" max={todayLocal()} {...bind('training_end_date')} /></Field>
            <Field label="Reason">
               <select required {...bind('drop_reason')}>
                  <option value="">Select a reason</option>
                  {DROP_REASONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
               </select>
            </Field>
         </div>
         <Field label="Remarks (optional)">
            <textarea rows="2" {...bind('outcome_remarks')} />
         </Field>
      </FormShell>
   );
}

/* ------------------------------------------------------------------ */
/* MANAGE mode: Overview tab                                           */
/* ------------------------------------------------------------------ */
function OverviewTab({ detail, run }) {
   const [mode, setMode] = useState(null);
   const base = `/api/maxima/progress/${detail.id}`;
   const finished = detail.status === 'Completed' || detail.status === 'Dropped';

   async function save(url, method, payload, confirmText) {
      if (confirmText && !window.confirm(confirmText)) return;
      const ok = await run(() => apiSend(url, method, payload));
      if (ok) setMode(null);
   }

   const cancel = () => setMode(null);

   return (
      <div>
         <AlertList alerts={[...detail.summary.alerts, ...registrationAlerts(detail)]} />

         <div className="pmActionBar">
            <p>
               {detail.status === 'Training Started' &&
                  'Training is ongoing. Record attendance and notes as it goes.'}
               {detail.status === 'Completed' && 'This OSY completed the training.'}
               {detail.status === 'Dropped' && 'This OSY was dropped from the training.'}
            </p>
            <div className="pmActionButtons">
               {detail.status === 'Training Started' && (
                  <>
                     <button className="pmBtnPrimary" onClick={() => setMode('complete')}>Mark Completed</button>
                     <button className="pmBtnGhost" onClick={() => setMode('drop')}>Drop</button>
                  </>
               )}
               {finished && (
                  <button className="pmBtnGhost" onClick={() => setMode('outcome')}>Edit Outcome</button>
               )}
            </div>
         </div>

         {mode === 'details' && (
            <DetailsForm
               detail={detail}
               title="Edit Training Details"
               submitLabel="Save Details"
               onSave={(payload) => save(`${base}/details`, 'PUT', payload)}
               onCancel={cancel}
            />
         )}
         {mode === 'complete' && (
            <CompleteForm
               detail={detail}
               title="Mark Training as Completed"
               submitLabel="Mark Completed"
               onSave={(payload) => save(`${base}/complete`, 'POST', payload, 'Mark this training as completed? The referrer will be notified.')}
               onCancel={cancel}
            />
         )}
         {mode === 'drop' && (
            <DropForm
               detail={detail}
               title="Drop OSY from Training"
               submitLabel="Drop OSY"
               onSave={(payload) => save(`${base}/drop`, 'POST', payload, 'Drop this OSY from the training? The referrer will be notified.')}
               onCancel={cancel}
            />
         )}
         {mode === 'outcome' && detail.status === 'Completed' && (
            <CompleteForm
               detail={detail}
               title="Edit Outcome"
               submitLabel="Save Outcome"
               onSave={(payload) => save(`${base}/outcome`, 'PUT', payload)}
               onCancel={cancel}
            />
         )}
         {mode === 'outcome' && detail.status === 'Dropped' && (
            <DropForm
               detail={detail}
               title="Edit Outcome"
               submitLabel="Save Outcome"
               onSave={(payload) => save(`${base}/outcome`, 'PUT', payload)}
               onCancel={cancel}
            />
         )}

         <div className="pmSectionBar">
            <span className="pmSectionTitle">Training details</span>
            {mode !== 'details' && (
               <button className="pmBtnGhost pmBtnSmall" onClick={() => setMode('details')}>Edit details</button>
            )}
         </div>
         <DetailsGrid detail={detail} />

         <OutcomeBlock detail={detail} />

         <div className="pmSectionGap" />
         <HistoryBlock detail={detail} />
      </div>
   );
}

/* ------------------------------------------------------------------ */
/* MANAGE mode: Attendance tab                                         */
/* ------------------------------------------------------------------ */
function AttendanceTab({ detail, run }) {
   const [values, bind] = useForm({ attendance_date: todayLocal(), status: 'present', remarks: '' });
   const [busy, setBusy] = useState(false);
   const summary = detail.summary;
   const records = detail.attendance ?? [];
   const programDays = detail.training_program?.duration_days;
   const canEdit = detail.status !== 'Accepted by Maxima';
   const minDate = (detail.started_on ?? detail.training_start_date ?? '').slice(0, 10) || undefined;
   const maxDate = detail.training_end_date && detail.training_end_date.slice(0, 10) < todayLocal()
   ? detail.training_end_date.slice(0, 10)
   : todayLocal();
   const classDayKeys = summary.class_days ?? ['mon', 'tue', 'wed', 'thu', 'fri'];
   const pickedDay = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(`${values.attendance_date}T00:00:00`).getDay()];
   const isClassDay = !values.attendance_date || classDayKeys.includes(pickedDay);

   async function submit(e) {
      e.preventDefault();
      setBusy(true);
      await run(() =>
         apiSend(`/api/maxima/progress/${detail.id}/attendance`, 'POST', {
            attendance_date: values.attendance_date,
            status: values.status,
            remarks: nz(values.remarks),
         })
      );
      setBusy(false);
   }

   async function remove(record) {
      if (!window.confirm('Remove this attendance record?')) return;
      await run(() => apiSend(`/api/maxima/progress/attendance/${record.id}`, 'DELETE'));
   }

   return (
      <div>
         <div className="pmAttChips">
            <div className="pmAttChip"><strong>{formatPercent(summary.attendance_rate)}</strong><span>Attendance rate</span></div>
            <div className="pmAttChip"><strong>{summary.present}</strong><span>Present</span></div>
            <div className="pmAttChip"><strong>{summary.late}</strong><span>Late</span></div>
            <div className="pmAttChip"><strong>{summary.absent}</strong><span>Absent</span></div>
            <div className="pmAttChip"><strong>{summary.excused}</strong><span>Excused</span></div>
            {programDays && (
               <div className="pmAttChip">
                  <strong>{summary.attendance_days} / {programDays}</strong>
                  <span>Class days recorded</span>
               </div>
            )}
         </div>

         {canEdit ? (
            <form className="pmForm" onSubmit={submit}>
               <h3 className="pmFormTitle">Record attendance</h3>
               {summary.unrecorded_days > 0 && (
                  <p className="pmHint">
                     {summary.unrecorded_days} past class {summary.unrecorded_days === 1 ? 'day has' : 'days have'} no record yet.
                  </p>
               )}
               <div className="pmFormGrid">
                  <Field label="Date">
                     <input type="date" required min={minDate} max={maxDate} {...bind('attendance_date')} />
                  </Field>
                  <Field label="Status">
                     <select {...bind('status')}>
                        <option value="present">Present</option>
                        <option value="late">Late</option>
                        <option value="absent">Absent</option>
                        <option value="excused">Excused</option>
                     </select>
                  </Field>
                  <Field label="Remarks (optional)">
                     <input type="text" placeholder="e.g. sick, no transportation" {...bind('remarks')} />
                  </Field>
               </div>
               {!isClassDay && (
                  <p className="pmHint">
                     That date is not a class day. Class days: {classDayKeys.map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(', ')}.
                  </p>
               )}
               <div className="pmFormActions">
                  <button type="submit" className="pmBtnPrimary" disabled={busy || !isClassDay}>
                     {busy ? 'Saving...' : 'Save Attendance'}
                  </button>
               </div>
               <p className="pmHint">
                  Saving a date that already has a record replaces it. Excused days don't count against the attendance rate.
               </p>
            </form>
         ) : (
            <div className="pmHint">Start the training first to record attendance.</div>
         )}

         {records.length === 0 ? (
            <div className="pmEmptyBlock">No attendance recorded yet.</div>
         ) : (
            <div className="pmTableWrap pmMiniWrap">
               <table className="pmTable pmMiniTable">
                  <thead>
                     <tr><th>Date</th><th>Status</th><th>Remarks</th><th></th></tr>
                  </thead>
                  <tbody>
                     {records.map((record) => (
                        <tr key={record.id}>
                           <td>{formatDate(record.attendance_date)}</td>
                           <td><span className={`pmBadge ${ATTENDANCE_CLASS[record.status]}`}>{record.status}</span></td>
                           <td>{record.remarks || '—'}</td>
                           <td>
                              {canEdit && (
                                 <button className="pmIconBtn pmIconBtnDanger" onClick={() => remove(record)} aria-label="Delete record">
                                    <span className="material-symbols-outlined">delete</span>
                                 </button>
                              )}
                           </td>
                        </tr>
                     ))}
                  </tbody>
               </table>
            </div>
         )}
      </div>
   );
}

/* ------------------------------------------------------------------ */
/* MANAGE mode: Assessments + Conduct tabs                             */
/* ------------------------------------------------------------------ */
function AssessmentsTab({ detail, run }) {
   const blank = { title: '', score: '', max_score: '100', assessed_on: todayLocal(), remarks: '' };
   const [values, bind, setValues] = useForm(blank);
   const [busy, setBusy] = useState(false);
   const canEdit = detail.status !== 'Accepted by Maxima';
   const s = detail.summary;

   async function submit(e) {
      e.preventDefault();
      setBusy(true);
      const ok = await run(() =>
         apiSend(`/api/maxima/progress/${detail.id}/assessments`, 'POST', {
            title: values.title.trim(),
            score: values.score,
            max_score: values.max_score,
            assessed_on: values.assessed_on,
            remarks: nz(values.remarks),
         })
      );
      setBusy(false);
      if (ok) setValues({ ...blank, max_score: values.max_score });
   }

   async function remove(a) {
      if (!window.confirm(`Delete "${a.title}"?`)) return;
      await run(() => apiSend(`/api/maxima/progress/assessments/${a.id}`, 'DELETE'));
   }

   return (
      <div>
         <div className="pmAttChips">
            <div className="pmAttChip"><strong>{formatPercent(s.assessment_average)}</strong><span>Average</span></div>
            <div className="pmAttChip"><strong>{s.assessment_count}</strong><span>Assessments</span></div>
         </div>

         {canEdit ? (
            <form className="pmForm" onSubmit={submit}>
               <h3 className="pmFormTitle">Record an assessment</h3>
               <div className="pmFormGrid">
                  <Field label="Assessment">
                     <input type="text" required placeholder="e.g. Written exam, Practical demo" {...bind('title')} />
                  </Field>
                  <Field label="Score"><input type="number" required min="0" step="0.01" {...bind('score')} /></Field>
                  <Field label="Out of"><input type="number" required min="1" step="0.01" {...bind('max_score')} /></Field>
                  <Field label="Date"><input type="date" required max={todayLocal()} {...bind('assessed_on')} /></Field>
                  <Field label="Remarks (optional)"><input type="text" {...bind('remarks')} /></Field>
               </div>
               <div className="pmFormActions">
                  <button type="submit" className="pmBtnPrimary" disabled={busy}>
                     {busy ? 'Saving...' : 'Save Assessment'}
                  </button>
               </div>
            </form>
         ) : (
            <div className="pmHint">Start the training first to record assessments.</div>
         )}

         <AssessmentTable items={detail.assessments ?? []} onDelete={canEdit ? remove : null} />
      </div>
   );
}

function ConductTab({ detail, run }) {
   const blank = { rating: 'good', remarks: '', recorded_on: todayLocal() };
   const [values, bind, setValues] = useForm(blank);
   const [busy, setBusy] = useState(false);
   const canEdit = detail.status !== 'Accepted by Maxima';

   async function submit(e) {
      e.preventDefault();
      setBusy(true);
      const ok = await run(() =>
         apiSend(`/api/maxima/progress/${detail.id}/conduct`, 'POST', {
            rating: values.rating,
            remarks: nz(values.remarks),
            recorded_on: values.recorded_on,
         })
      );
      setBusy(false);
      if (ok) setValues(blank);
   }

   async function remove(c) {
      if (!window.confirm('Delete this conduct remark?')) return;
      await run(() => apiSend(`/api/maxima/progress/conduct/${c.id}`, 'DELETE'));
   }

   return (
      <div>
         {canEdit ? (
            <form className="pmForm" onSubmit={submit}>
               <h3 className="pmFormTitle">Record conduct</h3>
               <div className="pmFormGrid">
                  <Field label="Rating">
                     <select {...bind('rating')}>
                        {CONDUCT.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                     </select>
                  </Field>
                  <Field label="Date"><input type="date" required max={todayLocal()} {...bind('recorded_on')} /></Field>
               </div>
               <Field label={values.rating === 'needs_improvement' ? 'Remarks (required)' : 'Remarks (optional)'}>
                  <textarea rows="2" required={values.rating === 'needs_improvement'} {...bind('remarks')} />
               </Field>
               <div className="pmFormActions">
                  <button type="submit" className="pmBtnPrimary" disabled={busy}>
                     {busy ? 'Saving...' : 'Save Conduct'}
                  </button>
               </div>
            </form>
         ) : (
            <div className="pmHint">Start the training first to record conduct.</div>
         )}

         <ConductList items={detail.conduct ?? []} onDelete={canEdit ? remove : null} />
      </div>
   );
}

/* ------------------------------------------------------------------ */
/* MANAGE mode: Documents tab                                          */
/* ------------------------------------------------------------------ */
function DocRow({ doc, run, canEdit }) {
   const [remarks, setRemarks] = useState(doc.remarks ?? '');
   const kind = requirementKind(doc);

   useEffect(() => {
      setRemarks(doc.remarks ?? '');
   }, [doc.remarks]);

   function save(status, remarkValue) {
      return run(() =>
         apiSend(`/api/maxima/progress/documents/${doc.id}`, 'PUT', { status, remarks: nz(remarkValue) })
      );
   }

   async function remove() {
      if (!window.confirm(`Remove "${doc.name}" from the list?`)) return;
      await run(() => apiSend(`/api/maxima/progress/documents/${doc.id}`, 'DELETE'));
   }

   return (
      <div className={`pmDocRow ${doc.status === 'received' ? 'pmDocRowDone' : ''}`}>
         <div className="pmDocName">
            <span>
               {doc.name}
               <span className={`pmReqTag pmReqTag${kind}`}>{kind}</span>
            </span>
            {doc.status === 'received' && doc.received_at && (
               <small>Received {formatDate(doc.received_at)}</small>
            )}
         </div>
         <div className="pmDocControls">
            <select value={doc.status} disabled={!canEdit} onChange={(e) => save(e.target.value, remarks)}>
               <option value="pending">Pending</option>
               <option value="received">Received</option>
               <option value="not_applicable">Not applicable</option>
            </select>
            <input
               type="text"
               placeholder="Note (optional)"
               disabled={!canEdit}
               value={remarks}
               onChange={(e) => setRemarks(e.target.value)}
               onBlur={() => {
                  if ((remarks || '') !== (doc.remarks || '')) save(doc.status, remarks);
               }}
            />
            {canEdit && kind === 'Custom' && (
               <button className="pmIconBtn pmIconBtnDanger" onClick={remove} aria-label="Remove document">
                  <span className="material-symbols-outlined">delete</span>
               </button>
            )}
         </div>
      </div>
   );
}

function DocumentsTab({ detail, run }) {
   const [name, setName] = useState('');
   const [busy, setBusy] = useState(false);
   const documents = detail.documents ?? [];
   const summary = detail.summary;
   const canEdit = ['Accepted by Maxima', 'Training Started'].includes(detail.status);

   async function add(e) {
      e.preventDefault();
      if (!name.trim()) return;
      setBusy(true);
      const ok = await run(() => apiSend(`/api/maxima/progress/${detail.id}/documents`, 'POST', { name: name.trim() }));
      setBusy(false);
      if (ok) setName('');
   }

   return (
      <div>
         <div className="pmSectionBar">
            <span className="pmSectionTitle">
               Requirements: {summary.docs_received} of {summary.docs_required} received
            </span>
         </div>

         <div className="pmDocList">
            {documents.map((doc) => <DocRow key={doc.id} doc={doc} run={run} canEdit={canEdit} />)}
         </div>

         {canEdit ? (
            <form className="pmInlineForm" onSubmit={add}>
               <input
                  type="text"
                  placeholder="Add another requirement (e.g. Parent consent)"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
               />
               <button type="submit" className="pmBtnPrimary" disabled={busy || !name.trim()}>
                  <span className="material-symbols-outlined">add</span>
                  Add
               </button>
            </form>
         ) : (
            <div className="pmHint">Requirements can no longer be changed for this OSY.</div>
         )}
      </div>
   );
}

/* ------------------------------------------------------------------ */
/* MANAGE mode: Notes tab                                              */
/* ------------------------------------------------------------------ */
function NotesTab({ detail, run }) {
   const [text, setText] = useState('');
   const [busy, setBusy] = useState(false);
   const notes = detail.notes ?? [];

   async function add(e) {
      e.preventDefault();
      if (!text.trim()) return;
      setBusy(true);
      const ok = await run(() => apiSend(`/api/maxima/progress/${detail.id}/notes`, 'POST', { note: text.trim() }));
      setBusy(false);
      if (ok) setText('');
   }

   async function remove(note) {
      if (!window.confirm('Delete this note?')) return;
      await run(() => apiSend(`/api/maxima/progress/notes/${note.id}`, 'DELETE'));
   }

   return (
      <div>
         <form className="pmForm" onSubmit={add}>
            <h3 className="pmFormTitle">Add a note about this OSY</h3>
            <Field label="Note">
               <textarea
                  rows="3"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="e.g. Often disrespectful to the trainer. Talked to the guardian."
               />
            </Field>
            <div className="pmFormActions">
               <button type="submit" className="pmBtnPrimary" disabled={busy || !text.trim()}>
                  {busy ? 'Saving...' : 'Add Note'}
               </button>
            </div>
         </form>

         {notes.length === 0 ? (
            <div className="pmEmptyBlock">No notes yet.</div>
         ) : (
            <div className="pmCardList">
               {notes.map((note) => (
                  <div className="pmCard" key={note.id}>
                     <div className="pmCardTop">
                        <span className="pmCardMeta">
                           {note.user?.name ?? 'Unknown'} · {formatDateTime(note.created_at)}
                        </span>
                        <button className="pmIconBtn pmIconBtnDanger" onClick={() => remove(note)} aria-label="Delete note">
                           <span className="material-symbols-outlined">delete</span>
                        </button>
                     </div>
                     <p className="pmCardText">{note.note}</p>
                  </div>
               ))}
            </div>
         )}
      </div>
   );
}

/* ------------------------------------------------------------------ */
/* MANAGE mode: Attendance Concerns tab (SK follows these up)          */
/* ------------------------------------------------------------------ */
function ConcernsTab({ detail, run, highlightId }) {
   const [text, setText] = useState('');
   const [busy, setBusy] = useState(false);
   const concerns = detail.concerns ?? [];
   const s = detail.summary;
   const started = detail.status !== 'Accepted by Maxima';
   const hasPending = concerns.some((c) => c.status === 'pending');
   const canRaise = started && s.concern_eligible && !hasPending;

   async function add(e) {
      e.preventDefault();
      if (!text.trim()) return;
      setBusy(true);
      const ok = await run(() =>
         apiSend(`/api/maxima/progress/${detail.id}/concerns`, 'POST', { description: text.trim() })
      );
      setBusy(false);
      if (ok) setText('');
   }

   async function remove(concern) {
      if (!window.confirm('Delete this pending attendance concern?')) return;
      await run(() => apiSend(`/api/maxima/progress/concerns/${concern.id}`, 'DELETE'));
   }

   let hint = 'Start the training first to raise attendance concerns.';
   if (started && hasPending) {
      hint = 'There is already a pending attendance concern. You can raise another one after the SK acts on it, or delete it if it was a mistake.';
   } else if (started) {
      hint = `An attendance concern can be raised once the attendance rate is below ${s.concern_rate}% (after at least ${s.concern_min_days} counted days; excused days don't count).`;
   }

   return (
      <div>
         <div className="pmAttChips">
            <div className="pmAttChip"><strong>{formatPercent(s.attendance_rate)}</strong><span>Attendance rate</span></div>
            <div className="pmAttChip"><strong>{concerns.length}</strong><span>Attendance concerns</span></div>
         </div>

         {canRaise ? (
            <form className="pmForm" onSubmit={add}>
               <h3 className="pmFormTitle">Raise an attendance concern</h3>
               <Field label="Attendance concern">
                  <textarea
                     rows="3"
                     required
                     value={text}
                     onChange={(e) => setText(e.target.value)}
                     placeholder="e.g. Attendance is very low. Guardian could not be reached. SK follow-up needed."
                  />
               </Field>
               <div className="pmFormActions">
                  <button type="submit" className="pmBtnPrimary" disabled={busy || !text.trim()}>
                     {busy ? 'Saving...' : 'Raise Attendance Concern'}
                  </button>
               </div>
               <p className="pmHint">The SK will see this attendance concern and can take action.</p>
            </form>
         ) : (
            <div className="pmNotice">
               <span className="material-symbols-outlined">info</span>
               <span>{hint}</span>
            </div>
         )}

         <ConcernList items={concerns} onDelete={started ? remove : null} highlightId={highlightId} />
      </div>
   );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */
function MaximaProgressMonitoring() {
   const [enrollees, setEnrollees] = useState([]);
   const [counts, setCounts] = useState(EMPTY_COUNTS);
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState(null);

   const [search, setSearch] = useState('');
   const [filter, setFilter] = useState('');
   const [page, setPage] = useState(1);
   const panelRef = useRef(null);

   const [selected, setSelected] = useState(null);
   const [mode, setMode] = useState('monitor'); // 'monitor' | 'manage'
   const [detailLoading, setDetailLoading] = useState(false);
   const [tab, setTab] = useState('overview');
   const [modalError, setModalError] = useState(null);
   const [searchParams, setSearchParams] = useSearchParams();
   const [highlightId, setHighlightId] = useState(null);

   useEffect(() => {
      fetchList();
   }, [search]);

   // open the concern from a notification link
   useEffect(() => {
      const referralId = searchParams.get('referral');
      const concernId = searchParams.get('concern');
      if (!referralId) return;

      if (concernId) setHighlightId(Number(concernId));
      openDetail(referralId, 'manage', 'concerns');
      setSearchParams({}, { replace: true });
   }, [searchParams]);

   // scroll to the highlighted concern, then fade the highlight
   useEffect(() => {
      if (!highlightId || !selected || mode !== 'manage' || tab !== 'concerns') return;
      const scrollTimer = setTimeout(() => {
         document.getElementById(`pmConcern-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
      const clearTimer = setTimeout(() => setHighlightId(null), 6000);
      return () => {
         clearTimeout(scrollTimer);
         clearTimeout(clearTimer);
      };
   }, [highlightId, selected, mode, tab]);

   // Close the modal with the Escape key (never by clicking outside)
   useEffect(() => {
      if (!selected && !detailLoading) return;
      function onKeyDown(e) {
         if (e.key === 'Escape') closeDetail();
      }
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
   }, [selected, detailLoading]);

   async function fetchList() {
      setError(null);
      try {
         const params = new URLSearchParams();
         if (search.trim()) params.append('search', search.trim());

         const data = await apiGet(`/api/maxima/progress?${params.toString()}`);
         setEnrollees(data.enrollees ?? []);
         setCounts(data.counts ?? EMPTY_COUNTS);
      } catch (err) {
         setError(err.message);
      } finally {
         setLoading(false);
      }
   }

   async function openDetail(id, nextMode, nextTab = 'overview') {
      setDetailLoading(true);
      setModalError(null);
      setMode(nextMode);
      setTab(nextTab);
      try {
         setSelected(await apiGet(`/api/maxima/progress/${id}`));
      } catch (err) {
         setError(err.message);
      } finally {
         setDetailLoading(false);
      }
   }

   function closeDetail() {
      setHighlightId(null);
      setSelected(null);
      setDetailLoading(false);
      setModalError(null);
   }

   function switchMode(next) {
      setMode(next);
      setTab('overview');
      setModalError(null);
   }

   // Runs a request that returns the refreshed OSY workspace, then refreshes the table
   async function run(requestFn) {
      setModalError(null);
      try {
         const data = await requestFn();
         if (data?.id) setSelected(data);
         await fetchList();
         return true;
      } catch (err) {
         setModalError(err.message);
         return false;
      }
   }

   const total = counts.ongoing + counts.completed + counts.dropped;

   function countFor(key) {
      switch (key) {
         case '': return total;
         case 'Training Started': return counts.ongoing;
         case 'Completed': return counts.completed;
         case 'Dropped': return counts.dropped;
         case 'attention': return counts.needs_attention;
         default: return 0;
      }
   }

   // Filter on the client, then put people who need follow-up at the top
   const rows = useMemo(() => {
      let list = enrollees;
      if (filter === 'attention') list = list.filter((r) => r.summary.needs_attention);
      else if (filter) list = list.filter((r) => r.status === filter);

      return [...list].sort(
         (a, b) => Number(b.summary.needs_attention) - Number(a.summary.needs_attention)
      );
   }, [enrollees, filter]);

   // Pagination
   const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
   const currentPage = Math.min(page, totalPages);
   const pageStart = (currentPage - 1) * PAGE_SIZE;
   const pageItems = rows.slice(pageStart, pageStart + PAGE_SIZE);
   const pageEnd = pageStart + pageItems.length;

   // Back to page 1 when the search or filter changes
   useEffect(() => {
      setPage(1);
   }, [search, filter]);

   function changePage(next) {
      setPage(next);
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
   }

   return (
      <>
         <div className='maximaDashboardBody'>
            <MaximaSideBar/>

            <div className='maximaProgMonitoringMainContent'>
               <div className="pmPage">
                  <div className="pmHeader">
                     <div>
                        <h1 className="pmTitle">Progress Management</h1>
                        <p className="pmSubtitle">
                           Monitor enrolled OSY at a glance, and open a record to manage their training.
                        </p>
                     </div>
                  </div>

                  <div className="pmPanel" ref={panelRef}>
                     <div className="pmToolbar">
                        <div className="pmPills">
                           {FILTERS.map(([key, label]) => (
                              <button
                                 key={key || 'all'}
                                 className={`pmPill ${filter === key ? 'pmPillActive' : ''} ${
                                    key === 'attention' && counts.needs_attention > 0 ? 'pmPillAlert' : ''
                                 }`}
                                 onClick={() => setFilter(key)}
                              >
                                 {label}
                                 <span className="pmPillCount">{countFor(key)}</span>
                              </button>
                           ))}
                        </div>
                        <div className="pmSearchBox">
                           <span className="material-symbols-outlined">search</span>
                           <input
                              type="text"
                              placeholder="Search by name..."
                              value={search}
                              onChange={(e) => setSearch(e.target.value)}
                           />
                        </div>
                     </div>

                     {error && <div className="pmAlert pmAlertError">{error}</div>}

                     <div className="pmTableWrap">
                        <table className="pmTable">
                           <thead>
                              <tr>
                                 <th>OSY</th>
                                 <th>Status</th>
                                 <th>Progress</th>
                                 <th>Attendance</th>
                                 <th>Documents</th>
                                 <th></th>
                              </tr>
                           </thead>
                           <tbody>
                              {loading && (
                                 <tr><td colSpan="6" className="pmEmpty">Loading...</td></tr>
                              )}
                              {!loading && rows.length === 0 && (
                                 <tr>
                                    <td colSpan="6" className="pmEmpty">
                                       {search.trim()
                                          ? 'No OSY match your search.'
                                          : enrollees.length === 0
                                          ? 'No enrolled OSY yet. They appear here once you enroll an accepted OSY from the Enrollees page.'
                                          : 'No OSY match this filter.'}
                                    </td>
                                 </tr>
                              )}
                              {pageItems.map((row) => (
                                 <tr key={row.id}>
                                    <td>
                                       <div className="pmPerson">
                                          <span className="pmAvatar">{initials(row.osy_profile)}</span>
                                          <div>
                                             <span className="pmPersonName">{fullName(row.osy_profile)}</span>
                                             <span className="pmPersonSub">
                                                {row.training_program?.name ?? '—'}
                                                {row.batch_name ? ` · ${row.batch_name}` : ''}
                                             </span>
                                             {row.status === 'Training Started' && (
                                                <RegistrationBadge
                                                   program={row.training_program}
                                                   className="pmRegBlock"
                                                />
                                             )}
                                             {row.summary.needs_attention && (
                                                <span className="pmFlag">
                                                   <span className="material-symbols-outlined">flag</span>
                                                   {row.summary.alerts[0]}
                                                   {row.summary.alerts.length > 1 && ` +${row.summary.alerts.length - 1} more`}
                                                </span>
                                             )}
                                          </div>
                                       </div>
                                    </td>
                                    <td><StatusTag status={row.status} /></td>
                                    <td><ProgressBar row={row} /></td>
                                    <td>
                                       <span className={rateClass(row.summary.attendance_rate)}>
                                          {formatPercent(row.summary.attendance_rate)}
                                       </span>
                                    </td>
                                    <td>{row.summary.docs_received}/{row.summary.docs_required}</td>
                                    <td className="pmActionsCell">
                                       <div className="pmRowActions">
                                          <button
                                             className="pmBtnGhost pmBtnSmall"
                                             onClick={() => openDetail(row.id, 'monitor')}
                                          >
                                             <span className="material-symbols-outlined">monitoring</span>
                                             Monitor
                                          </button>
                                          <button
                                             className="pmBtnPrimary pmBtnSmall"
                                             onClick={() => openDetail(row.id, 'manage')}
                                          >
                                             <span className="material-symbols-outlined">edit_note</span>
                                             Manage
                                          </button>
                                       </div>
                                    </td>
                                 </tr>
                              ))}
                           </tbody>
                        </table>
                     </div>

                     {/* Pager */}
                     {rows.length > 0 && (
                        <div className="pmPager">
                           <span className="pmPagerInfo">
                              Showing {pageStart + 1}-{pageEnd} of {rows.length}
                           </span>

                           <div className="pmPagerBtns">
                              <button
                                 type="button"
                                 className="pmPagerBtn"
                                 disabled={currentPage === 1}
                                 onClick={() => changePage(currentPage - 1)}
                              >
                                 Previous
                              </button>
                              <span className="pmPagerInfo">
                                 Page {currentPage} of {totalPages}
                              </span>
                              <button
                                 type="button"
                                 className="pmPagerBtn"
                                 disabled={currentPage === totalPages}
                                 onClick={() => changePage(currentPage + 1)}
                              >
                                 Next
                              </button>
                           </div>
                        </div>
                     )}
                  </div>
               </div>
            </div>
         </div>

         {(selected || detailLoading) && (
            <div className="pmOverlay">
               <div className="pmModal">
                  {detailLoading && !selected && <div className="pmModalLoading">Loading...</div>}

                  {selected && (
                     <>
                        <div className="pmModalHeader">
                           <div className="pmPerson">
                              <span className="pmAvatar pmAvatarLarge">{initials(selected.osy_profile)}</span>
                              <div>
                                 <h2 className="pmModalName">{fullName(selected.osy_profile)}</h2>
                                 <p className="pmModalProgram">
                                    {selected.training_program?.name ?? '—'} · <StatusTag status={selected.status} />
                                 </p>
                              </div>
                           </div>
                           <div className="pmModalHeaderRight">
                              <div className="pmSwitch" role="tablist" aria-label="View mode">
                                 <button
                                    className={`pmSwitchBtn ${mode === 'monitor' ? 'pmSwitchActive' : ''}`}
                                    onClick={() => switchMode('monitor')}
                                 >
                                    Monitor
                                 </button>
                                 <button
                                    className={`pmSwitchBtn ${mode === 'manage' ? 'pmSwitchActive' : ''}`}
                                    onClick={() => switchMode('manage')}
                                 >
                                    Manage
                                 </button>
                              </div>
                              <button className="pmCloseBtn" onClick={closeDetail} aria-label="Close">
                                 <span className="material-symbols-outlined">close</span>
                              </button>
                           </div>
                        </div>

                        <div className="pmModalBody">
                           {modalError && <div className="pmAlert pmAlertError">{modalError}</div>}

                           {mode === 'monitor' && <MonitorView detail={selected} />}

                           {mode === 'manage' && (
                              <>
                                 <div className="pmTabs">
                                    {MANAGE_TABS.map(([key, label]) => (
                                       <button
                                          key={key}
                                          className={`pmTab ${tab === key ? 'pmTabActive' : ''}`}
                                          onClick={() => setTab(key)}
                                       >
                                          {label}
                                       </button>
                                    ))}
                                 </div>

                                 {tab === 'overview' && <OverviewTab detail={selected} run={run} />}
                                 {tab === 'attendance' && <AttendanceTab detail={selected} run={run} />}
                                 {tab === 'concerns' && <ConcernsTab detail={selected} run={run} highlightId={highlightId} />}
                                 {tab === 'assessments' && <AssessmentsTab detail={selected} run={run} />}
                                 {tab === 'conduct' && <ConductTab detail={selected} run={run} />}
                                 {tab === 'notes' && <NotesTab detail={selected} run={run} />}
                                 {tab === 'documents' && <DocumentsTab detail={selected} run={run} />}
                              </>
                           )}
                        </div>
                     </>
                  )}
               </div>
            </div>
         )}
      </>
   );
}

export default MaximaProgressMonitoring;