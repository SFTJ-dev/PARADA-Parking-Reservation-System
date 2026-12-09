const PWD_SLOTS = 1;
const DEFAULT_LOT = 'ROL';
 
// ids for pin
const lots = [
    { id: 'UM', name: 'U-Mall', slots: 50, note: 'Motorcycle only', vehicle: 'Motorcycle' },
    { id: 'LIB', name: 'Library', slots: 20, note: 'CVSU staff only' },
    { id: 'CAS', name: 'CAS', slots: 20 },
    { id: 'ROL', name: 'Rolle Hall', slots: 40 },
    { id: 'ICON', name: 'ICON', slots: 30 },
    { id: 'CED', name: 'CED', slots: 30 },
    { id: 'ADM', name: 'Administration', slots: 30, note: 'CVSU staff only' },
    { id: 'CEIT', name: 'CEIT', slots: 7 },
    { id: 'CDC', name: 'CHILD Dev', slots: 16 }
];
const lotTotal = lots.reduce((sum, lot) => sum + lot.slots, 0);

// label
function getLot(id = currentZone) {
    return lots.find(lot => lot.id === id) || lots.find(lot => lot.id === DEFAULT_LOT) || lots[0];
}
function lotSlotId(lot, number) {
    return lot.id + '-' + String(number).padStart(2, '0');
}
function zoneFree(id) {
    const lot = getLot(id);
    return lot.slots - occupiedSlots.filter(slot => slot.startsWith(lot.id + '-')).length;
}
function openLot(id) {
    currentZone = id;
    selectedSlot = '';
    get('vehicle').value = prefs.vehicle; // WHY: undo U-Mall's forced Motorcycle; renderSlots re-applies it if needed
    if (location.hash !== '#dashboard') location.hash = 'dashboard';
    renderSlots();
}
 
// campus
document.querySelectorAll('#campus [data-lot]').forEach(el => {
    el.onclick = () => openLot(el.dataset.lot);
});
 
function renderCampus() {
    lots.forEach(lot => {
        const free = zoneFree(lot.id);
        const text = free + ' of ' + lot.slots + ' free';
        document.querySelectorAll('#campus [data-lot="' + lot.id + '"]').forEach(el => {
            const tip = el.querySelector('.pinTip');
            const count = el.querySelector('.lotFree');
            if (tip) tip.textContent = lot.name + ' · ' + text;
            if (count) count.textContent = text;
            el.setAttribute('aria-label', lot.name + ', ' + text + (lot.note ? ', ' + lot.note : ''));
        });
    });
}
 
// dashborad

function renderSlots() {
    const lot = getLot();
    if (selectedSlot && (occupiedSlots.includes(selectedSlot) || !selectedSlot.startsWith(lot.id + '-'))) selectedSlot = '';
    get('zoneTabs').innerHTML = '<a href="#campus" class="secondaryAction">← Campus map</a>' +
        '<span><b>' + safe(lot.name) + '</b>' +
        (lot.note ? '<span class="lotBadge">' + safe(lot.note) + '</span>' : '') +
        '<span class="lotBadge">Last ' + (PWD_SLOTS > 1 ? PWD_SLOTS + ' slots' : 'slot') + ': PWD only</span></span>';
 
 
    // grid 
    get('parkingRows').innerHTML = '';
    const rows = Math.ceil(lot.slots / 8);
    for (let row = 0; row < rows; row++) {
        const parkingRow = document.createElement('div');
        parkingRow.className = 'parkingRow';
        for (let col = 1; col <= 8; col++) {
            const number = row * 8 + col;
            if (number > lot.slots) break;
            const id = lotSlotId(lot, number);
            const occupied = occupiedSlots.includes(id);
            const pwd = number > lot.slots - PWD_SLOTS;
            const btn = document.createElement('button');
            btn.className = 'parkingSlot' + (pwd ? ' pwd' : '') + (occupied ? ' occupied' : '') + (selectedSlot === id ? ' selected' : '');
            btn.disabled = occupied || !!data.active || !ready;
            btn.setAttribute('aria-label', id + (pwd ? ' PWD only' : '') + (occupied ? ' occupied' : ' available'));
            btn.setAttribute('aria-pressed', selectedSlot === id);
            if (occupied) btn.innerHTML = '<img src="img/car.svg" alt=""><small>' + id + '</small>';
            else btn.innerHTML = id + (pwd ? '<small class="pwdTag">♿ PWD</small>' : '');
            btn.onclick = () => { selectedSlot = id; renderSlots(); };
            parkingRow.appendChild(btn);
        }
        get('parkingRows').appendChild(parkingRow);
        if (row < rows - 1) {
            const road = document.createElement('div');
            road.className = 'road'; road.textContent = 'DRIVEWAY';
            get('parkingRows').appendChild(road);
        }
    }
 
    // avail slot
    const available = lotTotal - occupiedSlots.length;
    get('slotAvailable').textContent = available;
    get('slotTotal').textContent = lotTotal;
    get('availableCount').textContent = available;
    get('occupiedCount').textContent = occupiedSlots.length;
    get('slotBarFill').innerHTML = '';
    const filled = Math.round(available / lotTotal * 24);
    for (let i = 0; i < 24; i++) {
        const bar = document.createElement('span');
        if (i < filled) bar.classList.add('filled');
        get('slotBarFill').appendChild(bar);
    }
    get('slotBarFill').setAttribute('aria-label', available + ' available spaces');
 
    // motor only
    const vehicle = get('vehicle');
    Array.from(vehicle.options).forEach(option => option.disabled = !!lot.vehicle && option.value !== lot.vehicle);
    if (lot.vehicle) vehicle.value = lot.vehicle;
 
    get('selectedSlot').textContent = selectedSlot || 'Select a slot';
    const bookBtn = get('bookBtn');
    bookBtn.disabled = !selectedSlot || !!data.active || !ready || busy;
    let hint = !ready ? 'Loading parking data...' : data.active ? 'You already have an active ticket.' : 'Choose a free slot on the parking map.';
    if (ready && !data.active) {
        if (lot.note) hint += ' ' + lot.name + ': ' + lot.note + '.';
        if (selectedSlot && Number(selectedSlot.split('-')[1]) > lot.slots - PWD_SLOTS) hint += ' This slot is for PWD only.';
    }
    get('bookingHint').textContent = hint;
}
