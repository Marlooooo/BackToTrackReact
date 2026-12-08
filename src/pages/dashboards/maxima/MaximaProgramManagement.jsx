import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import MaximaSideBar from '../../../components/maximaSideBar';
import './MaximaProgramManagement.css';

function getCookie(name) {
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? decodeURIComponent(match[2]) : null;
}

async function ensureCsrfCookie() {
  await fetch('/sanctum/csrf-cookie', { credentials: 'include' });
}

async function defaultsApi(url, method = 'GET', body) {
  if (method !== 'GET') await ensureCsrfCookie();

  const res = await fetch(url, {
    method,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(method !== 'GET' && { 'X-XSRF-TOKEN': getCookie('XSRF-TOKEN') }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message ?? 'Request failed.');
  return data;
}

// Same list as TrainingProgram::SECTORS
const SECTORS = [
  'Tourism (Hotel & Restaurant)',
  'Social, Community Development and Other Service',
  'Electrical and Electronics',
  'Information and Communication Technology',
  'TVET',
  'Construction',
];

const OTHER_SECTOR = 'Other Programs';

const PAGE_SIZE = 10;

const DAYS = [
  ['mon', 'Mon'],
  ['tue', 'Tue'],
  ['wed', 'Wed'],
  ['thu', 'Thu'],
  ['fri', 'Fri'],
  ['sat', 'Sat'],
  ['sun', 'Sun'],
];

const EMPTY_FORM = {
  name: '',
  sector: '',
  description: '',
  requirements: '',
  schedule: '',
  schedule_days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  schedule_start: '',
  schedule_end: '',
  break_start: '',
  break_end: '',
  duration_days: '',
  duration_hours: '',
  ctpr_number: '',
  date_issued: '',
  valid_until: '',
  slots: '',
  status: 'active',
};

const HISTORY_FIELDS = {
  name: 'Program name',
  sector: 'Sector',
  description: 'Description',
  requirements: 'Requirements',
  schedule: 'Schedule',
  schedule_days: 'Class days',
  schedule_start: 'Start time',
  schedule_end: 'End time',
  break_start: 'Break start',
  break_end: 'Break end',
  duration_days: 'Training days',
  duration_hours: 'Training hours',
  ctpr_number: 'CTPR number',
  date_issued: 'Date issued',
  valid_until: 'Valid until',
  slots: 'Slots',
  tesda_accredited: 'TESDA accreditation',
  status: 'Status',
  image: 'Program image',
};

const HISTORY_ACTION = {
  created: 'Program created',
  updated: 'Program edited',
  deleted: 'Program removed',
};

const VALIDITY = {
  valid: { label: 'Valid', className: 'pmgmtValidityValid' },
  expiring: { label: 'Expiring soon', className: 'pmgmtValidityExpiring' },
  expired: { label: 'Expired', className: 'pmgmtValidityExpired' },
};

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

// Date only (Y-m-d), no timezone shift
function formatDate(value) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-PH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatDuration(program) {
  const days = program.duration_days;
  const hours = program.duration_hours;
  if (!days && !hours) return '—';
  if (days && hours) return `${days} days (${hours} hrs)`;
  return days ? `${days} days` : `${hours} hrs`;
}
function dailyHours(form) {
  if (!form.schedule_start || !form.schedule_end) return null;
  const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let minutes = toMinutes(form.schedule_end) - toMinutes(form.schedule_start);
  if (form.break_start && form.break_end) {
    minutes -= toMinutes(form.break_end) - toMinutes(form.break_start);
  }
  return minutes > 0 ? Math.round((minutes / 60) * 10) / 10 : null;
}

function formatTime(value) {
  const [h, m] = String(value).split(':');
  const hour = Number(h);
  if (Number.isNaN(hour) || m === undefined) return String(value);
  return `${hour % 12 || 12}:${m.slice(0, 2)} ${hour >= 12 ? 'PM' : 'AM'}`;
}

function formatHistoryValue(field, value) {
  if (value === null || value === undefined || value === '') return 'Empty';
  if (Array.isArray(value)) {
    return value.length === 0
      ? 'Empty'
      : value.map((item) => String(item).charAt(0).toUpperCase() + String(item).slice(1)).join(', ');
  }
  if (['schedule_start', 'schedule_end', 'break_start', 'break_end'].includes(field)) {
    return formatTime(value);
  }
  if (field === 'tesda_accredited') return value ? 'Accredited' : 'Not accredited';
  if (field === 'status') return value === 'active' ? 'Active' : 'Inactive';
  if (field === 'date_issued' || field === 'valid_until') return formatDate(value);
  if (field === 'duration_days') return `${value} days`;
  if (field === 'duration_hours') return `${value} hrs`;
  return String(value);
}

// Groups programs by sector in flyer order
function groupBySector(list) {
  const groups = SECTORS.map((sector) => ({
    sector,
    items: list
      .filter((p) => p.sector === sector)
      .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
  }));

  const others = list
    .filter((p) => !SECTORS.includes(p.sector))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));

  if (others.length > 0) groups.push({ sector: OTHER_SECTOR, items: others });

  return groups.filter((group) => group.items.length > 0);
}

function MaximaProgramManagement() {
  const [programs, setPrograms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [page, setPage] = useState(1);
  const listRef = useRef(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [existingImage, setExistingImage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [showPosting, setShowPosting] = useState(false);
  const [showDefaults, setShowDefaults] = useState(false);
  const [defaults, setDefaults] = useState([]);
  const [newDefault, setNewDefault] = useState('');
  const [defaultsBusy, setDefaultsBusy] = useState(false);
  const [defaultsError, setDefaultsError] = useState('');
  const [historyTarget, setHistoryTarget] = useState(null);
  const [historyItems, setHistoryItems] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(null);
  const latestHistory = useRef(0);
  const fileInputRef = useRef(null);

  useEffect(() => {
    fetchPrograms();
  }, []);

  // Escape closes the add/edit, remove, posting and defaults modals
  useEffect(() => {
    if (!isModalOpen && !deleteTarget && !showPosting && !showDefaults) return;
    function onKeyDown(e) {
      if (e.key !== 'Escape' || saving) return;
      setIsModalOpen(false);
      setDeleteTarget(null);
      setShowPosting(false);
      setShowDefaults(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, deleteTarget, showPosting, showDefaults, saving]);

  async function fetchPrograms(silent = false) {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/training-programs', {
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Could not load training programs.');
      const data = await res.json();
      setPrograms(data.data ?? data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Escape closes the history modal
  useEffect(() => {
    if (!historyTarget) return;
    function onKeyDown(e) {
      if (e.key === 'Escape') closeHistory();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [historyTarget]);

  async function openHistory(program) {
    const requestId = ++latestHistory.current;
    setHistoryTarget(program);
    setHistoryItems([]);
    setHistoryError(null);
    setHistoryLoading(true);

    try {
      const res = await fetch(`/api/training-programs/${program.id}/history`, {
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message ?? 'Could not load the history.');
      if (requestId !== latestHistory.current) return;
      setHistoryItems(data);
    } catch (err) {
      if (requestId !== latestHistory.current) return;
      setHistoryError(err.message);
    } finally {
      if (requestId === latestHistory.current) setHistoryLoading(false);
    }
  }

  function closeHistory() {
    latestHistory.current += 1;
    setHistoryTarget(null);
    setHistoryLoading(false);
  }

  async function openDefaults() {
    setShowDefaults(true);
    setDefaultsError('');
    setNewDefault('');
    try {
      setDefaults(await defaultsApi('/api/maxima/default-requirements'));
    } catch (err) {
      setDefaultsError(err.message);
    }
  }

  async function addDefault() {
    const name = newDefault.trim();
    if (!name) return;

    setDefaultsBusy(true);
    setDefaultsError('');
    try {
      await defaultsApi('/api/maxima/default-requirements', 'POST', { name });
      setNewDefault('');
      setDefaults(await defaultsApi('/api/maxima/default-requirements'));
      await fetchPrograms(true);
    } catch (err) {
      setDefaultsError(err.message);
    } finally {
      setDefaultsBusy(false);
    }
  }

  async function removeDefault(item) {
    if (!window.confirm(`Remove "${item.name}" from the default requirements? It will be removed from Accepted OSY who haven't submitted it yet.`)) {
      return;
    }

    setDefaultsBusy(true);
    setDefaultsError('');
    try {
      await defaultsApi(`/api/maxima/default-requirements/${item.id}`, 'DELETE');
      setDefaults(await defaultsApi('/api/maxima/default-requirements'));
      await fetchPrograms(true);
    } catch (err) {
      setDefaultsError(err.message);
    } finally {
      setDefaultsBusy(false);
    }
  }

  const visiblePrograms = useMemo(() => {
    const query = search.trim().toLowerCase();

    return programs.filter((p) => {
      const matchesSearch =
        (p.name ?? '').toLowerCase().includes(query) ||
        (p.ctpr_number ?? '').toLowerCase().includes(query);
      const matchesStatus = statusFilter === 'all' || p.status === statusFilter;
      const matchesSector =
        sectorFilter === 'all' ||
        (sectorFilter === OTHER_SECTOR ? !SECTORS.includes(p.sector) : p.sector === sectorFilter);
      return matchesSearch && matchesStatus && matchesSector;
    });
  }, [programs, search, statusFilter, sectorFilter]);

  const groupedVisible = useMemo(() => groupBySector(visiblePrograms), [visiblePrograms]);

  // Pagination
  const sortedVisible = useMemo(() => groupedVisible.flatMap((group) => group.items), [groupedVisible]);
  const totalPages = Math.max(1, Math.ceil(sortedVisible.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageItems = sortedVisible.slice(pageStart, pageStart + PAGE_SIZE);
  const pageEnd = pageStart + pageItems.length;
  const pageGroups = useMemo(() => groupBySector(pageItems), [pageItems]);

  // Back to page 1 when the search or filters change
  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, sectorFilter]);

  function changePage(next) {
    setPage(next);
    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const postingGroups = useMemo(
    () =>
      groupBySector(
        programs.filter((p) => p.status === 'active' && p.validity_status !== 'expired')
      ),
      [programs]
  );

  // Same list on every program
  const defaultRequirements = programs[0]?.default_requirements ?? [];

  function resetImageState() {
    setImageFile(null);
    setImagePreview(null);
    setExistingImage(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function openAddModal() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    resetImageState();
    setIsModalOpen(true);
  }

  function openEditModal(program) {
    setEditingId(program.id);
    setForm({
      name: program.name ?? '',
      sector: program.sector ?? '',
      description: program.description ?? '',
      requirements: program.requirements ?? '',
      schedule: program.schedule ?? '',
      schedule_days: program.schedule_days ?? [],
      schedule_start: (program.schedule_start ?? '').slice(0, 5),
      schedule_end: (program.schedule_end ?? '').slice(0, 5),
      break_start: (program.break_start ?? '').slice(0, 5),
      break_end: (program.break_end ?? '').slice(0, 5),
      duration_days: program.duration_days ?? '',
      duration_hours: program.duration_hours ?? '',
      ctpr_number: program.ctpr_number ?? '',
      date_issued: program.date_issued ?? '',
      valid_until: program.valid_until ?? '',
      slots: program.slots ?? '',
      status: program.status ?? 'active',
    });
    setFormError(null);
    setImageFile(null);
    setImagePreview(program.image_url ?? null);
    setExistingImage(program.image_url ?? null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setIsModalOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setIsModalOpen(false);
  }

  function handleChange(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }
  function toggleDay(day) {
    setForm((prev) => ({
      ...prev,
      schedule_days: prev.schedule_days.includes(day)
        ? prev.schedule_days.filter((d) => d !== day)
        : [...prev.schedule_days, day],
    }));
  }
  function handleImageChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  }

  // Discards a newly picked file and goes back to the saved image (if any)
  function handleUndoImage() {
    setImageFile(null);
    setImagePreview(existingImage);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleSubmit(e) {
    e.preventDefault();

    if (form.date_issued && form.valid_until && form.valid_until < form.date_issued) {
      setFormError('"Valid until" must be on or after the date issued.');
      return;
    }

    if (form.schedule_start && form.schedule_end && form.schedule_end <= form.schedule_start) {
      setFormError('The end time must be after the start time.');
      return;
    }

    setSaving(true);
    setFormError(null);

    const url = editingId ? `/api/training-programs/${editingId}` : '/api/training-programs';

    const body = new FormData();
    body.append('name', form.name);
    body.append('sector', form.sector ?? '');
    body.append('description', form.description ?? '');
    body.append('requirements', form.requirements ?? '');
    form.schedule_days.forEach((day) => body.append('schedule_days[]', day));
    body.append('schedule_start', form.schedule_start ?? '');
    body.append('schedule_end', form.schedule_end ?? '');
    body.append('break_start', form.break_start ?? '');
    body.append('break_end', form.break_end ?? '');
    body.append('duration_days', String(form.duration_days ?? ''));
    body.append('duration_hours', String(form.duration_hours ?? ''));
    body.append('ctpr_number', form.ctpr_number ?? '');
    body.append('date_issued', form.date_issued ?? '');
    body.append('valid_until', form.valid_until ?? '');
    body.append('slots', String(Number(form.slots) || 0));
    body.append('status', form.status);
    if (imageFile) body.append('image', imageFile);
    if (editingId) body.append('_method', 'PUT');

    try {
      await ensureCsrfCookie();

      const res = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'X-XSRF-TOKEN': getCookie('XSRF-TOKEN'),
        },
        body,
      });

      if (!res.ok) {
        const responseBody = await res.json().catch(() => null);
        throw new Error(responseBody?.message ?? 'Could not save the program.');
      }

      setIsModalOpen(false);
      await fetchPrograms();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    try {
      await ensureCsrfCookie();

      const res = await fetch(`/api/training-programs/${deleteTarget.id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'X-XSRF-TOKEN': getCookie('XSRF-TOKEN'),
        },
      });
      if (!res.ok) throw new Error('Could not remove the program.');
      setPrograms((prev) => prev.filter((p) => p.id !== deleteTarget.id));
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteTarget(null);
    }
  }

  const hoursPerDay = dailyHours(form);

  return (
    <>
      <div className="maximaDashboardBody">
        <MaximaSideBar />

        <div className="programManagementMainDiv">
          <div className="programManagementTopPart">
            <h1>Program Management</h1>
            <p>Manage MAXIMA training programs and information.</p>
          </div>

          <div className="programManagementBotPart">
            <div className="programManagementAddDiv">
              <input
                type="text"
                className="programSearchInput"
                placeholder="Search name or CTPR number..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />

              <select
                className="programStatusFilter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>

              <select
                className="programStatusFilter programSectorFilter"
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
              >
                <option value="all">All Sectors</option>
                {SECTORS.map((sector) => (
                  <option key={sector} value={sector}>
                    {sector}
                  </option>
                ))}
                <option value={OTHER_SECTOR}>{OTHER_SECTOR}</option>
              </select>

              <div className="programManagementActions">
                <button className="programPostingBtn" onClick={() => setShowPosting(true)}>
                  View Posting
                </button>
                
                <button className="programPostingBtn" onClick={openDefaults}>
                  Default requirements
                </button>
            
                <button className="programAddBtn" onClick={openAddModal}>
                  + Add Program
                </button>
              </div>
            </div>

            {defaultRequirements.length > 0 && (
              <div className="pmgmtReqCard">
                <div>
                  <span className="pmgmtReqCardTitle">Default requirements</span>
                  <span className="pmgmtHint">
                    Required for every program. Use the Default requirements button to change them.
                  </span>
                </div>
                <ul className="pmgmtReqChips">
                  {defaultRequirements.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="programManagementList" ref={listRef}>
              {error && <div className="pmgmtBanner pmgmtBannerError">{error}</div>}

              {loading ? (
                <div className="pmgmtEmpty">Loading programs…</div>
              ) : visiblePrograms.length === 0 ? (
                <div className="pmgmtEmpty">
                  <p>No programs found.</p>
                  <span>Try a different search term or filter, or add a new program.</span>
                </div>
              ) : (
                <>
                <div className="programTableWrap">
                  <table className="programTable">
                    <thead>
                      <tr>
                        <th>Qualification</th>
                        <th>Training duration</th>
                        <th>CTPR number</th>
                        <th>Date issued</th>
                        <th>Valid until</th>
                        <th>Slots</th>
                        <th>Status</th>
                        <th aria-label="Actions"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageGroups.map((group) => (
                        <Fragment key={group.sector}>
                          <tr className="programTable__sectorRow">
                            <td colSpan={8}>
                              {group.sector}
                              <span className="programTable__sectorCount">{group.items.length}</span>
                            </td>
                          </tr>

                          {group.items.map((program) => {
                            const validity = VALIDITY[program.validity_status];

                            return (
                              <tr key={program.id}>
                                <td>
                                  <div className="programTable__nameCell">
                                    <div className="programTable__thumb">
                                      {program.image_url ? (
                                        <img src={program.image_url} alt="" />
                                      ) : (
                                        <span className="programTable__thumbFallback">
                                          {program.name?.charAt(0)?.toUpperCase() || '?'}
                                        </span>
                                      )}
                                    </div>
                                    <div className="programTable__nameText">
                                      <span className="programTable__name">{program.name}</span>
                                      {program.schedule && (
                                        <span className="programTable__sub">{program.schedule}</span>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td>{formatDuration(program)}</td>
                                <td>{program.ctpr_number || '—'}</td>
                                <td>{formatDate(program.date_issued)}</td>
                                <td>
                                  <div>{formatDate(program.valid_until)}</div>
                                  {validity && (
                                    <span className={`pmgmtStatus ${validity.className}`}>
                                      {validity.label}
                                    </span>
                                  )}
                                </td>
                                <td>
                                  {program.slots_left} left of {program.slots}
                                </td>
                                <td>
                                  <span
                                    className={`pmgmtStatus ${
                                      program.status === 'active'
                                        ? 'pmgmtStatusActive'
                                        : 'pmgmtStatusInactive'
                                    }`}
                                  >
                                    {program.status === 'active' ? 'Active' : 'Inactive'}
                                  </span>
                                </td>
                                <td className="programTable__actions">
                                  <button
                                    className="programHistoryBtn"
                                    onClick={() => openHistory(program)}
                                  >
                                    History
                                  </button>
                                  <button
                                    className="programEditBtn"
                                    onClick={() => openEditModal(program)}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    className="programDeleteBtn"
                                    onClick={() => setDeleteTarget(program)}
                                  >
                                    Remove
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pager */}
                <div className="pmgmtPager">
                  <span className="pmgmtPagerInfo">
                    Showing {pageStart + 1}-{pageEnd} of {sortedVisible.length}
                  </span>

                  <div className="pmgmtPagerBtns">
                    <button
                      type="button"
                      className="pmgmtPagerBtn"
                      disabled={currentPage === 1}
                      onClick={() => changePage(currentPage - 1)}
                    >
                      Previous
                    </button>
                    <span className="pmgmtPagerInfo">
                      Page {currentPage} of {totalPages}
                    </span>
                    <button
                      type="button"
                      className="pmgmtPagerBtn"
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

      {/* Add / Edit modal */}
      {isModalOpen && (
        <div className="pmgmtModalOverlay">
          <div
            className="pmgmtModal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="programModalTitle"
          >
            <div className="pmgmtModalHeader">
              <div>
                <h2 id="programModalTitle">{editingId ? 'Edit Program' : 'Add New Program'}</h2>
                <p>
                  {editingId
                    ? 'Update the details of this training program.'
                    : 'Fill in the details to create a new training program.'}
                </p>
              </div>
              <button
                type="button"
                className="pmgmtModalClose"
                onClick={closeModal}
                disabled={saving}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit} className="pmgmtForm">
              <div className="pmgmtModalBody">
                {/* Image */}
                <div className="pmgmtSection">
                  <span className="pmgmtSectionTitle">Program image</span>
                  <div className="pmgmtImageRow">
                    <div
                      className="pmgmtImageDrop"
                      onClick={() => fileInputRef.current?.click()}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                    >
                      {imagePreview ? (
                        <img src={imagePreview} alt="Preview" />
                      ) : (
                        <div className="pmgmtImageDropPlaceholder">
                          <svg
                            width="26"
                            height="26"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="17 8 12 3 7 8" />
                            <line x1="12" y1="3" x2="12" y2="15" />
                          </svg>
                          <span>Click to upload</span>
                        </div>
                      )}
                    </div>

                    <div className="pmgmtImageInfo">
                      <p>PNG or JPG, up to 2MB.</p>
                      <p className="pmgmtHint">A clear landscape photo works best.</p>
                      <div className="pmgmtImageBtns">
                        <button
                          type="button"
                          className="pmgmtBtn pmgmtBtnGhost pmgmtBtnSm"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          {imagePreview ? 'Change' : 'Upload'}
                        </button>
                        {imageFile && (
                          <button
                            type="button"
                            className="pmgmtBtn pmgmtBtnGhost pmgmtBtnSm"
                            onClick={handleUndoImage}
                          >
                            Undo
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageChange}
                    hidden
                  />
                </div>

                {/* Program information */}
                <div className="pmgmtSection">
                  <span className="pmgmtSectionTitle">Program information</span>

                  <label className="pmgmtField">
                    <span className="pmgmtLabel">
                      Qualification name <em>*</em>
                    </span>
                    <input
                      type="text"
                      value={form.name}
                      onChange={(e) => handleChange('name', e.target.value)}
                      placeholder="e.g. Barista NC II"
                      required
                    />
                  </label>

                  <label className="pmgmtField">
                    <span className="pmgmtLabel">Description</span>
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={form.description}
                      onChange={(e) => handleChange('description', e.target.value)}
                      placeholder="Briefly describe what this program covers"
                    />
                    <span className="pmgmtCounter">{form.description.length}/500</span>
                  </label>

                  <label className="pmgmtField">
                    <span className="pmgmtLabel">Additional requirements</span>
                    <textarea
                      rows={3}
                      value={form.requirements}
                      onChange={(e) => handleChange('requirements', e.target.value)}
                      placeholder="Optional. Default requirements apply to every program automatically."
                    />
                  </label>
                </div>

                {/* TESDA registration */}
                <div className="pmgmtSection">
                  <span className="pmgmtSectionTitle">TESDA registration</span>

                  <label className="pmgmtField">
                    <span className="pmgmtLabel">Sector</span>
                    <select
                      value={form.sector}
                      onChange={(e) => handleChange('sector', e.target.value)}
                    >
                      <option value="">Select a sector</option>
                      {SECTORS.map((sector) => (
                        <option key={sector} value={sector}>
                          {sector}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="pmgmtFormRow">
                    <label className="pmgmtField">
                      <span className="pmgmtLabel">Training days</span>
                      <input
                        type="number"
                        min="1"
                        value={form.duration_days}
                        onChange={(e) => handleChange('duration_days', e.target.value)}
                        placeholder="e.g. 23"
                      />
                    </label>

                    <label className="pmgmtField">
                      <span className="pmgmtLabel">Training hours</span>
                      <input
                        type="number"
                        min="1"
                        value={form.duration_hours}
                        onChange={(e) => handleChange('duration_hours', e.target.value)}
                        placeholder="e.g. 178"
                      />
                    </label>
                  </div>

                  {editingId && (
                    <span className="pmgmtHint">
                      Changes to training days, hours and schedule apply to new enrollments only. OSY who already started keep the values they started with.
                    </span>
                  )}

                  <label className="pmgmtField">
                    <span className="pmgmtLabel">CTPR number</span>
                    <input
                      type="text"
                      maxLength={50}
                      value={form.ctpr_number}
                      onChange={(e) => handleChange('ctpr_number', e.target.value)}
                      placeholder="e.g. 20230129TRSBRT213009"
                    />
                  </label>

                  <div className="pmgmtFormRow">
                    <label className="pmgmtField">
                      <span className="pmgmtLabel">Date issued</span>
                      <input
                        type="date"
                        value={form.date_issued}
                        onChange={(e) => handleChange('date_issued', e.target.value)}
                      />
                    </label>

                    <label className="pmgmtField">
                      <span className="pmgmtLabel">Valid until</span>
                      <input
                        type="date"
                        value={form.valid_until}
                        onChange={(e) => handleChange('valid_until', e.target.value)}
                      />
                    </label>
                  </div>
                </div>

                {/* Schedule & availability */}
                <div className="pmgmtSection">
                  <span className="pmgmtSectionTitle">Schedule &amp; availability</span>

                  <div className="pmgmtField">
                    <span className="pmgmtLabel">Class days</span>
                    <div className="pmgmtDays">
                      {DAYS.map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={`pmgmtDay ${form.schedule_days.includes(key) ? 'pmgmtDayActive' : ''}`}
                          aria-pressed={form.schedule_days.includes(key)}
                          onClick={() => toggleDay(key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {form.schedule && form.schedule_days.length === 0 && (
                      <span className="pmgmtHint">
                        Current schedule: {form.schedule}. Pick days and times to replace it.
                      </span>
                    )}
                  </div>

                  <div className="pmgmtFormRow">
                    <label className="pmgmtField">
                      <span className="pmgmtLabel">Start time</span>
                      <input
                        type="time"
                        value={form.schedule_start}
                        onChange={(e) => handleChange('schedule_start', e.target.value)}
                      />
                    </label>

                    <label className="pmgmtField">
                      <span className="pmgmtLabel">End time</span>
                      <input
                        type="time"
                        value={form.schedule_end}
                        onChange={(e) => handleChange('schedule_end', e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="pmgmtFormRow">
                    <label className="pmgmtField">
                      <span className="pmgmtLabel">Break start (optional)</span>
                      <input
                        type="time"
                        value={form.break_start}
                        onChange={(e) => handleChange('break_start', e.target.value)}
                      />
                    </label>

                    <label className="pmgmtField">
                      <span className="pmgmtLabel">Break end (optional)</span>
                      <input
                        type="time"
                        value={form.break_end}
                        onChange={(e) => handleChange('break_end', e.target.value)}
                      />
                    </label>
                  </div>

                  {hoursPerDay && (
                    <span className="pmgmtHint">About {hoursPerDay} training hours per day.</span>
                  )}

                  <div className="pmgmtFormRow">
                    <label className="pmgmtField">
                      <span className="pmgmtLabel">
                        Slots <em>*</em>
                      </span>
                      <input
                        type="number"
                        min="0"
                        value={form.slots}
                        onChange={(e) => handleChange('slots', e.target.value)}
                        placeholder="0"
                        required
                      />
                    </label>

                    <label className="pmgmtField">
                      <span className="pmgmtLabel">Status</span>
                      <select
                        value={form.status}
                        onChange={(e) => handleChange('status', e.target.value)}
                      >
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                      </select>
                    </label>
                  </div>
                </div>

                {formError && (
                  <div className="pmgmtBanner pmgmtBannerError pmgmtBannerInModal" role="alert">
                    {formError}
                  </div>
                )}
              </div>

              <div className="pmgmtModalFooter">
                <button
                  type="button"
                  className="pmgmtBtn pmgmtBtnGhost"
                  onClick={closeModal}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button type="submit" className="pmgmtBtn pmgmtBtnPrimary" disabled={saving}>
                  {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add program'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Remove confirmation modal */}
      {deleteTarget && (
        <div className="pmgmtModalOverlay">
          <div
            className="pmgmtModal pmgmtModalSmall"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="deleteModalTitle"
          >
            <div className="pmgmtConfirmBody">
              <div className="pmgmtConfirmIcon">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </div>
              <h2 id="deleteModalTitle">Remove program?</h2>
              <p>
                This will remove <strong>{deleteTarget.name}</strong>. Referrals already linked to
                it are not deleted, but the program will no longer be available for new referrals.
              </p>
            </div>
            <div className="pmgmtModalFooter pmgmtModalFooterCenter">
              <button className="pmgmtBtn pmgmtBtnGhost" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button className="pmgmtBtn pmgmtBtnDanger" onClick={confirmDelete}>
                Remove program
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Default requirements modal */}
      {showDefaults && (
        <div className="pmgmtModalOverlay">
          <div
            className="pmgmtModal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="defaultsModalTitle"
          >
            <div className="pmgmtModalHeader">
              <div>
                <h2 id="defaultsModalTitle">Default requirements</h2>
                <p>Applies to every program. OSY see this list in Avail Courses.</p>
              </div>
              <button
                type="button"
                className="pmgmtModalClose"
                onClick={() => setShowDefaults(false)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="pmgmtDefaultsBody">
              {defaultsError && (
                <div className="pmgmtBanner pmgmtBannerError pmgmtBannerInModal" role="alert">
                  {defaultsError}
                </div>
              )}

              <div className="pmgmtSection">
                <span className="pmgmtSectionTitle">Current list</span>

                {defaults.length === 0 ? (
                  <span className="pmgmtHint">No default requirements yet.</span>
                ) : (
                  <ul className="pmgmtDefaultsList">
                    {defaults.map((item) => (
                      <li className="pmgmtDefaultsItem" key={item.id}>
                        <span>{item.name}</span>
                        <button
                          type="button"
                          className="programDeleteBtn"
                          onClick={() => removeDefault(item)}
                          disabled={defaultsBusy}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="pmgmtSection">
                <span className="pmgmtSectionTitle">Add a requirement</span>
                <div className="pmgmtDefaultsAdd">
                  <input
                    type="text"
                    placeholder="e.g. Safety waiver"
                    aria-label="New requirement name"
                    maxLength={100}
                    value={newDefault}
                    onChange={(e) => setNewDefault(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addDefault()}
                    disabled={defaultsBusy}
                  />
                  <button
                    type="button"
                    className="pmgmtBtn pmgmtBtnPrimary"
                    onClick={addDefault}
                    disabled={defaultsBusy || !newDefault.trim()}
                  >
                    Add
                  </button>
                </div>
                <span className="pmgmtHint">
                  New requirements are added as pending to every OSY who is still Accepted. OSY who
                  already started training are not affected.
                </span>
              </div>
            </div>

            <div className="pmgmtModalFooter">
              <button
                type="button"
                className="pmgmtBtn pmgmtBtnGhost"
                onClick={() => setShowDefaults(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Program posting modal */}
      {showPosting && (
        <div className="pmgmtModalOverlay">
          <div
            className="pmgmtModal pmgmtModalXL"
            role="dialog"
            aria-modal="true"
            aria-labelledby="postingModalTitle"
          >
            <div className="pmgmtModalHeader">
              <div>
                <h2 id="postingModalTitle">Program Posting</h2>
                <p>Certificate of TVET Program Registration Summary</p>
              </div>
              <button
                type="button"
                className="pmgmtModalClose"
                onClick={() => setShowPosting(false)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="pmgmtPostingBody">
              {postingGroups.length === 0 ? (
                <div className="pmgmtEmpty">
                  <p>No active programs to post.</p>
                </div>
              ) : (
                postingGroups.map((group) => (
                  <div className="pmgmtPostingGroup" key={group.sector}>
                    <h3>{group.sector}</h3>
                    <div className="programTableWrap">
                      <table className="pmgmtPostingTable">
                        <thead>
                          <tr>
                            <th>Qualification</th>
                            <th>Training duration</th>
                            <th>CTPR number</th>
                            <th>Date issued</th>
                            <th>Valid until</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.items.map((program) => (
                            <tr key={program.id}>
                              <td>{program.name}</td>
                              <td>{formatDuration(program)}</td>
                              <td>{program.ctpr_number || '—'}</td>
                              <td>{formatDate(program.date_issued)}</td>
                              <td>{formatDate(program.valid_until)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))
              )}

              {defaultRequirements.length > 0 && (
                <div className="pmgmtPostingReq">
                  <h3>Requirements</h3>
                  <ul>
                    {defaultRequirements.map((name) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="pmgmtModalFooter">
              <button
                type="button"
                className="pmgmtBtn pmgmtBtnGhost"
                onClick={() => setShowPosting(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Program history modal */}
      {historyTarget && (
        <div className="pmgmtModalOverlay">
          <div
            className="pmgmtModal pmgmtModalWide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="historyModalTitle"
          >
            <div className="pmgmtModalHeader">
              <div>
                <h2 id="historyModalTitle">Program History</h2>
                <p>{historyTarget.name}</p>
              </div>
              <button
                type="button"
                className="pmgmtModalClose"
                onClick={closeHistory}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="pmgmtHistoryBody">
              {historyLoading && <div className="pmgmtEmpty">Loading history…</div>}

              {historyError && (
                <div className="pmgmtBanner pmgmtBannerError pmgmtBannerInModal" role="alert">
                  {historyError}
                </div>
              )}

              {!historyLoading && !historyError && historyItems.length === 0 && (
                <div className="pmgmtEmpty">
                  <p>No changes recorded yet.</p>
                  <span>Edits made from now on will appear here.</span>
                </div>
              )}

              {historyItems.length > 0 && (
                <ul className="pmgmtHistoryList">
                  {historyItems.map((item) => (
                    <li className="pmgmtHistoryItem" key={item.id}>
                      <span
                        className={`pmgmtHistoryDot ${
                          item.action === 'deleted' ? 'pmgmtHistoryDotDeleted' : ''
                        }`}
                      />
                      <div className="pmgmtHistoryContent">
                        <div className="pmgmtHistoryTop">
                          <span className="pmgmtHistoryAction">
                            {HISTORY_ACTION[item.action] ?? item.action}
                          </span>
                          <span className="pmgmtHistoryMeta">
                            {formatDateTime(item.created_at)}
                            {item.user?.name ? ` · ${item.user.name}` : ''}
                          </span>
                        </div>

                        {(item.changes ?? []).map((change) => (
                          <div className="pmgmtHistoryChange" key={change.field}>
                            <span className="pmgmtHistoryField">
                              {HISTORY_FIELDS[change.field] ?? change.field}
                            </span>
                            {item.action === 'created' ? (
                              <span className="pmgmtHistoryNew">
                                {formatHistoryValue(change.field, change.new)}
                              </span>
                            ) : (
                              <span className="pmgmtHistoryDiff">
                                <span className="pmgmtHistoryOld">
                                  {formatHistoryValue(change.field, change.old)}
                                </span>
                                <span className="pmgmtHistoryArrow">→</span>
                                <span className="pmgmtHistoryNew">
                                  {formatHistoryValue(change.field, change.new)}
                                </span>
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="pmgmtModalFooter">
              <button type="button" className="pmgmtBtn pmgmtBtnGhost" onClick={closeHistory}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default MaximaProgramManagement;