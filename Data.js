// PARKING DATA
// WHY: a few taken slots so the demo (and your tickets/history tests) don't look like an empty campus.
const demoOccupied = ['ROL-03', 'ROL-04', 'ROL-11', 'ROL-12', 'ROL-18', 'ROL-25', 'CAS-02', 'CAS-09', 'ICON-05', 'ICON-14', 'CED-07', 'UM-01', 'UM-02', 'UM-03', 'UM-10', 'UM-21', 'CEIT-03', 'CDC-06'];
let currentZone = 'ROL';
let selectedSlot = '';
let currentUser = null;
let data = { active: null, history: [] };
let occupiedSlots = [];
let isDemo = false;
let ready = false;
let busy = false;
let signingUp = false;
let notices = [];
let notificationsOn = true;
let prefs = { plate: '', vehicle: 'Car', duration: 60 };
const get = id => document.getElementById(id);

//eto para kahit irefresh yung page, di nawawala yung inedit sa demo mode
function loadDemo() {
    try {
        const saved = JSON.parse(localStorage.getItem('paradaLocalStorage'));
        if (saved) return saved;
    } catch (err) { console.log(err); }
    return { active: null, history: [], name: 'Demo student' };
}

//eto para ma-save sa localStorage yung inedit sa demo mode
function saveDemo() {
    localStorage.setItem('paradaLocalStorage', JSON.stringify(data));
    occupiedSlots = demoOccupied.slice();
    if (data.active) occupiedSlots.push(data.active.slot);
    renderAll();
}


function message(id, text, success = false) {
    get(id).textContent = text;
    get(id).classList.toggle('success', success);
}
function safe(text) {
    const span = document.createElement('span');
    span.textContent = text == null ? '' : String(text);
    return span.innerHTML;
}
function formatDate(value) {
    return new Date(value).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
}
// WHY: small formatters so the ticket, history and notifications all show time the same way.
function formatTime(value) {
    return new Date(value).toLocaleTimeString('en-PH', { timeStyle: 'short' });
}
function timeAgo(value) {
    const mins = Math.floor((Date.now() - new Date(value)) / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return mins + ' min ago';
    if (mins < 1440) return Math.floor(mins / 60) + ' h ago';
    return formatDate(value);
}
function timeLeftText(end) {
    const mins = Math.max(0, Math.ceil((new Date(end) - Date.now()) / 60000));
    return (mins >= 60 ? Math.floor(mins / 60) + ' h ' + (mins % 60) + ' min' : mins + ' min') + ' left';
}
// WHY: a ticket only stores the slot id ("ROL-12"). The lot is already inside that id, so we derive
// the lot name instead of saving it twice (and the Firebase data never needs to change).
function lotName(slot) {
    const lot = lots.find(l => String(slot).startsWith(l.id + '-'));
    return lot ? lot.name : '';
}



// THEME
// WHY: the choice is saved on its own key (not per user) so the login page can be dark too.
// The inline script in index.html's <head> sets the first value before the page paints (no white flash).
const themeQuery = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
    const choice = localStorage.getItem('paradaTheme') || 'system';
    const dark = choice === 'dark' || (choice === 'system' && themeQuery.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
themeQuery.addEventListener('change', applyTheme);
applyTheme();

// PREFERENCES (booking defaults)
function prefsKey() { return 'paradaPrefs-' + (currentUser ? currentUser.uid : 'guest'); }
function loadPrefs() {
    try { return { plate: '', vehicle: 'Car', duration: 60, ...JSON.parse(localStorage.getItem(prefsKey())) }; }
    catch (err) { return { plate: '', vehicle: 'Car', duration: 60 }; }
}
function savePrefs() { localStorage.setItem(prefsKey(), JSON.stringify(prefs)); }



// NAVIGATION
const navItems = document.querySelectorAll('.navAct');
function showPage() {
    let page = location.hash.slice(1);
    if (page === 'home') page = 'dashboard';
    if (!['dashboard','campus','ticket','history','settings'].includes(page)) page = 'dashboard';
    document.querySelectorAll('.page').forEach(section => section.hidden = section.id !== page);
    navItems.forEach(item => {
        const active = item.dataset.target === page;
        item.classList.toggle('activeNav', active);
        if (active) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
    });
    setNotifPanel(false);
}
window.addEventListener('hashchange', showPage);
get('profileBtn').addEventListener('click', () => location.hash = 'settings');

// DASHBOARD
// UNNECESARY


// RESERVATION
get('bookingForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !ready || !selectedSlot || data.active) return;
    const plate = get('plate').value.trim().toUpperCase();
    if (!/^[A-Z0-9 -]{2,12}$/.test(plate)) { message('appMessage', 'Enter a valid plate number.'); return; }
    const now = new Date();
    const end = new Date(now);
    const parts = get('exitTime').value.split(':');
    end.setHours(Number(parts[0]), Number(parts[1]), 0, 0);
    if (!Number.isFinite(end.getTime()) || end <= now) { message('appMessage', 'Choose an exit time later today.'); return; }
    const ticket = { id: 'P-' + Date.now().toString(36).toUpperCase(), slot: selectedSlot, plate, vehicle: get('vehicle').value, start: now.toISOString(), end: end.toISOString() };
    busy = true; renderSlots();
    try {
        if (isDemo) {
            if (occupiedSlots.includes(ticket.slot)) throw new Error('That space is already occupied.');
            data.active = ticket; saveDemo();
        } else await window.paradaFirebase.reserve(ticket);
        selectedSlot = ''; get('bookingForm').reset(); setBookingDefaults();
        addNotice('Reservation confirmed for ' + ticket.slot + ' at ' + lotName(ticket.slot) + '.');
        message('appMessage', 'Parking reserved successfully.', true);
        location.hash = 'ticket';
    } catch (err) { message('appMessage', err.message || 'Unable to reserve parking.'); }
    finally { busy = false; renderAll(); }
});

// WHY: one function closes a ticket no matter the reason (ended, cancelled, expired). Moving the ticket
// into history and sending the notification happen together here, so they can never get out of sync.
const closeMessages = {
    Completed: slot => 'Your parking session at ' + slot + ' has ended. The space is free again.',
    Cancelled: slot => 'You cancelled your reservation for ' + slot + '.',
    Expired: slot => 'Your reservation for ' + slot + ' has expired and the space was released.'
};
async function closeTicket(ticket, status) {
    if (isDemo) {
        data.history.unshift({ ...ticket, status, closed: new Date().toISOString() });
        data.active = null; saveDemo();
    } else await window.paradaFirebase.finish(ticket, status);
    addNotice(closeMessages[status](ticket.slot));
}
async function finishReservation(status) {
    if (busy || !ready || !data.active) return;
    if (!confirm(status === 'Cancelled' ? 'Cancel this reservation?' : 'End your parking session and release the space?')) return;
    const ticket = data.active;
    busy = true; renderAll();
    try {
        await closeTicket(ticket, status);
        message('appMessage', status === 'Cancelled' ? 'Reservation cancelled.' : 'Parking space released.', true);
        location.hash = 'history';
    } catch (err) { message('appMessage', err.message || 'Unable to release parking.'); }
    finally { busy = false; renderAll(); }
}

// WHY: before this, a ticket stayed "active" forever after its exit time and blocked the slot (and the
// one-ticket-per-user rule). Now it closes itself as "Expired" and the history/notification follow.
async function checkExpiry() {
    const ticket = data.active;
    if (!ticket || busy || !ready || new Date(ticket.end) > new Date()) return;
    busy = true;
    try { await closeTicket(ticket, 'Expired'); }
    catch (err) { message('appMessage', err.message || 'Unable to close the expired ticket.'); }
    finally { busy = false; renderAll(); }
}
// OPTIONAL: 15-minute heads-up. Skipped for short bookings so it doesn't fire right after "confirmed".
function remindIfEnding() {
    const ticket = data.active;
    if (!ticket || localStorage.getItem('paradaReminded') === ticket.id) return;
    const left = new Date(ticket.end) - Date.now();
    if (left > 0 && left <= 15 * 60000 && new Date(ticket.end) - new Date(ticket.start) > 15 * 60000) {
        localStorage.setItem('paradaReminded', ticket.id);
        addNotice('Your reservation for ' + ticket.slot + ' ends in about ' + Math.ceil(left / 60000) + ' minutes.');
    }
}
function tick() {
    if (!currentUser) return;
    checkExpiry(); remindIfEnding();
    if (!get('ticket').hidden) renderTicket();
}
setInterval(tick, 30000);

// TICKET
function renderTicket() {
    const ticket = data.active;
    // dashboard summary card (kept from before, now with the lot and exit time)
    get('currentTitle').textContent = ticket ? 'Parking space ' + ticket.slot : 'No active ticket';
    get('currentDetail').textContent = ticket ? ticket.plate + ' · ' + lotName(ticket.slot) + ' · until ' + formatTime(ticket.end) : 'Your parking details will appear here.';

    const box = get('ticketContent');
    if (!ticket) {
        box.innerHTML = '<div class="emptyState"><p class="muted">You have no active ticket.</p><a href="#dashboard" class="secondaryAction">Reserve a space →</a></div>';
        return;
    }
    // WHY: users can only hold ONE ticket, so there's nothing to "tap to expand". The dashboard card is
    // the summary and this page is the full detail view.
    box.innerHTML =
        '<div class="ticketCard">' +
            '<div class="ticketTop"><div><p class="eyebrow">TICKET ' + safe(ticket.id) + '</p>' +
            '<h2>' + safe(ticket.slot) + '</h2><p class="muted">' + safe(lotName(ticket.slot)) + '</p></div>' +
            '<span class="statusBadge st-active">Active</span></div>' +
            '<dl class="ticketDetails">' +
                '<div><dt>Plate number</dt><dd>' + safe(ticket.plate) + '</dd></div>' +
                '<div><dt>Vehicle</dt><dd>' + safe(ticket.vehicle) + '</dd></div>' +
                '<div><dt>Reserved at</dt><dd>' + safe(formatTime(ticket.start)) + '</dd></div>' +
                '<div><dt>Exit by</dt><dd>' + safe(formatTime(ticket.end)) + '</dd></div>' +
            '</dl>' +
            '<p class="timeLeft">' + safe(timeLeftText(ticket.end)) + '</p>' +
            '<div class="ticketActions">' +
                '<button id="endBtn" class="submitAction" type="button">End session</button>' +
                '<button id="cancelBtn" class="dangerBtn" type="button">Cancel reservation</button>' +
            '</div>' +
        '</div>';
    get('endBtn').onclick = () => finishReservation('Completed');
    get('cancelBtn').onclick = () => finishReservation('Cancelled');
    get('endBtn').disabled = get('cancelBtn').disabled = busy || !ready;
}

// HISTORY
function renderHistory() {
    // WHY: "every input is stored" -> the active ticket is shown on top as "Active", then every closed
    // one with its final status. Nothing needs to be saved twice; history is just data.history + data.active.
    const rows = (data.active ? [{ ...data.active, status: 'Active' }] : []).concat(data.history || []);
    const box = get('historyContent');
    if (!rows.length) {
        box.innerHTML = '<div class="emptyState"><p class="muted">No reservations yet. Your past tickets will show up here.</p><a href="#dashboard" class="secondaryAction">Find a space →</a></div>';
        return;
    }
    box.innerHTML = '<div class="tableWrap"><table class="historyTable"><thead><tr>' +
        '<th>Date</th><th>Space</th><th>Plate</th><th>Vehicle</th><th>Time</th><th>Status</th></tr></thead><tbody>' +
        rows.map(row => {
            const status = String(row.status || '');
            return '<tr>' +
                '<td>' + safe(new Date(row.start).toLocaleDateString('en-PH', { dateStyle: 'medium' })) + '</td>' +
                '<td><b>' + safe(row.slot) + '</b><small>' + safe(lotName(row.slot)) + '</small></td>' +
                '<td>' + safe(row.plate) + '</td>' +
                '<td>' + safe(row.vehicle) + '</td>' +
                '<td>' + safe(formatTime(row.start) + ' – ' + formatTime(row.end)) + '</td>' +
                '<td><span class="statusBadge st-' + status.toLowerCase().replace(/[^a-z]/g, '') + '">' + safe(status) + '</span></td>' +
                '</tr>';
        }).join('') + '</tbody></table></div>';
}
function renderAll() { renderSlots(); renderCampus(); renderTicket(); renderHistory(); }

// NOTIFICATIONS AND SETTINGS
// WHY: notices are now {text, time, read} objects saved per user. Before, they were plain strings that
// disappeared on refresh. "read" lets the yellow dot mean "something new" instead of "something happened once".
function noticeKey() { return 'paradaNoticeLog-' + currentUser.uid; }
function loadNotices() {
    try { const saved = JSON.parse(localStorage.getItem(noticeKey())); return Array.isArray(saved) ? saved : []; }
    catch (err) { return []; }
}
function saveNotices() { localStorage.setItem(noticeKey(), JSON.stringify(notices)); }
function addNotice(text) {
    // WHY: "off" really means off. Nothing is lost because History still records every reservation.
    if (!notificationsOn || !currentUser) return;
    notices.unshift({ text, time: new Date().toISOString(), read: false });
    notices = notices.slice(0, 20);
    saveNotices(); renderNotices();
}
function renderNotices() {
    get('notifDot').hidden = !notificationsOn || !notices.some(n => !n.read);
    get('clearNotices').hidden = !notices.length || !notificationsOn;
    get('notifList').innerHTML = !notificationsOn ? '<p class="muted">Notifications are turned off.</p>' : notices.length ? notices.map(n => '<div class="notice' + (n.read ? '' : ' unread') + '">' + safe(n.text) + '<small>' + safe(timeAgo(n.time)) + '</small></div>').join('') : '<p class="muted">No new notifications.</p>';
}
function setNotifPanel(open) {
    get('notifPanel').hidden = !open;
    get('notifBtn').setAttribute('aria-expanded', String(open));
    if (open && currentUser) {
        // render first (unread ones get highlighted), then mark everything read and hide the dot
        renderNotices();
        if (notices.some(n => !n.read)) { notices.forEach(n => n.read = true); saveNotices(); }
        get('notifDot').hidden = true;
    }
}
get('notifBtn').onclick = event => {
    event.stopPropagation();
    setNotifPanel(get('notifPanel').hidden);
};
get('clearNotices').onclick = () => { notices = []; saveNotices(); renderNotices(); };
// close on outside click / Escape (expected behaviour for any popover, and keyboard-friendly)
document.addEventListener('click', event => {
    if (!get('notifPanel').hidden && !get('notifPanel').contains(event.target)) setNotifPanel(false);
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !get('notifPanel').hidden) { setNotifPanel(false); get('notifBtn').focus(); }
});

function renderProfile() {
    const name = currentUser.displayName || currentUser.email?.split('@')[0] || 'Student';
    get('headerName').textContent = name;
    get('headerRole').textContent = isDemo ? 'Demo user' : 'Parking user';
    get('avatar').textContent = name[0].toUpperCase();
    get('greeting').textContent = 'Welcome, ' + name + '!';
    renderSettings();
}
// SETTINGS
function renderSettings() {
    if (!currentUser) return;
    get('setName').value = currentUser.displayName || '';
    get('setName').disabled = get('saveName').disabled = !isDemo;
    get('setNameHint').textContent = isDemo ? 'Shown in the header and your welcome message.' : 'Your name comes from your login account.';
    get('setEmail').textContent = currentUser.email || '—';
    get('setTheme').value = localStorage.getItem('paradaTheme') || 'system';
    get('setNotif').checked = notificationsOn;
    get('setPlate').value = prefs.plate;
    get('setVehicle').value = prefs.vehicle;
    get('setDuration').value = String(prefs.duration);
    // WHY: clear/reset only touch this browser's demo data. Real accounts live in Firebase,
    // so those buttons would need backend code (and shouldn't be one click away).
    get('dataCard').hidden = !isDemo;
}
get('saveName').onclick = () => {
    const name = get('setName').value.trim();
    if (!isDemo) return;
    if (!name) { message('setNameMsg', 'Enter a name first.'); return; }
    currentUser.displayName = name; data.name = name;
    saveDemo(); renderProfile();
    message('setNameMsg', 'Name updated.', true);
};
get('setTheme').onchange = event => { localStorage.setItem('paradaTheme', event.target.value); applyTheme(); };
get('setNotif').onchange = event => {
    notificationsOn = event.target.checked;
    localStorage.setItem('paradaNotices-' + currentUser.uid, String(notificationsOn));
    renderNotices();
};
get('setPlate').onchange = event => {
    const plate = event.target.value.trim().toUpperCase();
    if (plate && !/^[A-Z0-9 -]{2,12}$/.test(plate)) { message('setPrefsMsg', 'Enter a valid plate number.'); return; }
    prefs.plate = plate; savePrefs(); setBookingDefaults();
    message('setPrefsMsg', 'Default saved.', true);
};
get('setVehicle').onchange = event => { prefs.vehicle = event.target.value; savePrefs(); setBookingDefaults(); message('setPrefsMsg', 'Default saved.', true); };
get('setDuration').onchange = event => { prefs.duration = Number(event.target.value); savePrefs(); setBookingDefaults(); message('setPrefsMsg', 'Default saved.', true); };
get('clearHistory').onclick = () => {
    if (!isDemo || !data.history.length) { message('dataMsg', 'There is no history to clear.'); return; }
    if (!confirm('Delete all past reservations from this browser?')) return;
    data.history = []; saveDemo();
    message('dataMsg', 'History cleared.', true);
};
get('resetDemo').onclick = () => {
    if (!isDemo || !confirm('Reset the demo? Your ticket, history, notifications and settings will be erased.')) return;
    ['paradaLocalStorage', 'paradaNoticeLog-demo', 'paradaPrefs-demo', 'paradaNotices-demo', 'paradaReminded'].forEach(key => localStorage.removeItem(key));
    location.reload();
};

// WHY: renamed from setDefaultTime because it now also fills the plate and vehicle from Settings,
// and the exit time uses your chosen default duration instead of a fixed 1 hour.
function setBookingDefaults() {
    const end = new Date(Date.now() + prefs.duration * 60 * 1000);
    if (end.getDate() !== new Date().getDate()) get('exitTime').value = '23:59';
    else get('exitTime').value = String(end.getHours()).padStart(2,'0') + ':' + String(end.getMinutes()).padStart(2,'0');
    get('plate').value = prefs.plate;
    get('vehicle').value = prefs.vehicle;
}

// LOGIN / SIGN UP
function showAuth() {
    ready = false; isDemo = false; currentUser = null; data = { active: null, history: [] }; occupiedSlots = []; selectedSlot = ''; notices = [];
    get('app').hidden = true; get('authPage').hidden = false;
    get('authForm').reset(); message('appMessage', '');
}
function showApp(user, demo = false) {
    currentUser = user; isDemo = demo; ready = demo; selectedSlot = ''; currentZone = 'ROL';
    prefs = loadPrefs(); notices = loadNotices();
    data = demo ? loadDemo() : { active: null, history: [] };
    occupiedSlots = demo ? demoOccupied.concat(data.active ? [data.active.slot] : []) : [];
    notificationsOn = localStorage.getItem('paradaNotices-' + user.uid) !== 'false';
    get('notifPanel').hidden = true;
    get('authPage').hidden = true; get('app').hidden = false; get('demoBanner').hidden = !demo;
    get('liveLabel').textContent = demo ? 'Demo data' : 'Connecting…';
    get('todayDate').textContent = new Date().toLocaleDateString('en-PH', { weekday:'short', month:'long', day:'numeric', year:'numeric' });
    setBookingDefaults(); renderProfile(); renderAll(); renderNotices(); showPage();
    tick(); // catches a ticket that expired while the user was away
}
get('toggleAuth').onclick = () => {
    signingUp = !signingUp;
    get('nameField').hidden = !signingUp; get('authName').required = signingUp;
    get('resetPassword').hidden = signingUp;
    get('authPassword').autocomplete = signingUp ? 'new-password' : 'current-password';
    get('authTitle').textContent = signingUp ? 'Create your account' : 'Log in to your account';
    get('authSubtitle').textContent = signingUp ? 'Sign up to start reserving parking.' : 'Enter your details to continue.';
    get('authSubmit').textContent = signingUp ? 'Sign up' : 'Log in';
    get('authPrompt').textContent = signingUp ? 'Already have an account?' : "Don't have an account?";
    get('toggleAuth').textContent = signingUp ? 'Log in' : 'Sign up'; message('authMessage', '');
};
function firebaseReady() {
    if (!window.paradaFirebase) { message('authMessage', 'Firebase is not connected yet. See README or explore demo mode.'); return false; }
    return true;
}
get('authForm').onsubmit = async event => {
    event.preventDefault(); if (!firebaseReady()) return;
    get('authSubmit').disabled = true;
    try {
        await window.paradaFirebase.emailLogin(get('authEmail').value.trim(), get('authPassword').value, signingUp, get('authName').value.trim());
        message('authMessage', '');
    } catch (err) { message('authMessage', err.message); }
    finally { get('authSubmit').disabled = false; }
};
get('googleBtn').onclick = async () => {
    if (!firebaseReady()) return;
    get('googleBtn').disabled = true;
    try { await window.paradaFirebase.googleLogin(); message('authMessage', ''); }
    catch (err) { message('authMessage', err.message); }
    finally { get('googleBtn').disabled = false; }
};
get('resetPassword').onclick = async () => {
    if (!firebaseReady()) return;
    const email = get('authEmail');
    if (!email.value || !email.checkValidity()) { message('authMessage', 'Enter your email address first.'); return; }
    try { await window.paradaFirebase.reset(email.value.trim()); message('authMessage', 'Password reset email sent if the account exists.', true); }
    catch (err) { message('authMessage', err.message); }
};
get('demoBtn').onclick = () => {
    if (window.paradaFirebase?.authPending) return;
    const saved = loadDemo();
    location.hash = 'dashboard'; showApp({ uid: 'demo', displayName: saved.name || 'Demo student', email: 'demo@example.com' }, true);
};
async function logout() {
    if (isDemo) showAuth();
    else if (firebaseReady()) {
        try { await window.paradaFirebase.logout(); } catch (err) { message('appMessage', err.message); }
    }
}
get('logoutBtn').onclick = logout; get('exitDemo').onclick = logout;

// Firebase.js calls these when user or parking data changes.
window.paradaUI = {
    signedIn(user) { showApp(user); },
    signedOut() { if (!isDemo) showAuth(); },
    profileChanged(user) { if (!isDemo && currentUser) { currentUser = user; renderProfile(); } },
    sync(slots, userData, connected) {
        if (isDemo || !currentUser) return;
        occupiedSlots = slots; data = userData; ready = connected;
        get('liveLabel').textContent = connected ? 'Live parking' : 'Connecting…';
        renderAll(); tick();
    },
    error(text) { ready = false; get('liveLabel').textContent = 'Not connected'; message('appMessage', text); renderSlots(); }
};
