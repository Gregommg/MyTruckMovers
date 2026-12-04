const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const money = (value) => `KES ${Number(value || 0).toLocaleString()}`;
const date = (value) => value ? new Date(value).toLocaleString() : '-';
let adminKey = '';
let payoutEnabled = false;

async function adminApi(path, options = {}) {
  const headers = { 'x-admin-key': adminKey };
  if (options.body) headers['Content-Type'] = 'application/json';
  const response = await fetch(`/api/admin/${path}`, {
    ...options,
    credentials: 'same-origin',
    headers: { ...headers, ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Admin request failed');
  return data;
}

function showDashboard() {
  $('#loginPanel').classList.add('hidden');
  $('#dashboard').classList.remove('hidden');
  $('#topActions').classList.remove('hidden');
}

function lockDashboard() {
  adminKey = '';
  $('#adminKey').value = '';
  $('#loginPanel').classList.remove('hidden');
  $('#dashboard').classList.add('hidden');
  $('#topActions').classList.add('hidden');
}

function renderOverview(data) {
  $('#customerTotal').textContent = Number(data.customers || 0).toLocaleString();
  $('#driverTotal').textContent = Number(data.drivers || 0).toLocaleString();
  $('#pendingTotal').textContent = Number(data.pendingDrivers || 0).toLocaleString();
  $('#activeTotal').textContent = Number(data.activeTrips || 0).toLocaleString();
  $('#collectedTotal').textContent = money(data.collected);
  $('#commissionTotal').textContent = money(data.commission);
  $('#payableTotal').textContent = money(data.driverPayable);
  $('#paidTripsTotal').textContent = Number(data.paidTrips || 0).toLocaleString();
  payoutEnabled = Boolean(data.automaticPayoutEnabled);
  $('#payoutConfigMessage').textContent = payoutEnabled
    ? 'Automatic M-Pesa B2C payouts are configured. Funds are sent only after payment verification and delivery.'
    : 'Automatic payouts are not configured. Add the MPESA_B2C_* settings in Render before enabling driver transfers.';
}

async function loadSettings() {
  const settings = await adminApi('settings');
  $('#commissionPercent').value = settings.commissionPercent;
  $('#prices').innerHTML = settings.truckTypes.map((truck) => `
    <div class="price-row" data-truck="${esc(truck.id)}">
      <h3>${esc(truck.label)}</h3>
      <label>Base fare (KES)<input type="number" min="0" step="1" data-price="base" value="${Number(truck.base)}"></label>
      <label>Per km (KES)<input type="number" min="1" step="1" data-price="perKm" value="${Number(truck.perKm)}"></label>
    </div>`).join('');
}

function fileLink(reference, label) {
  if (!reference) return 'Missing';
  return `<a href="/api/admin/files/${encodeURIComponent(reference)}" target="_blank" rel="noopener">${label}</a>`;
}

async function loadDrivers() {
  const rows = await adminApi('drivers');
  $('#drivers').innerHTML = rows.length ? rows.map((driver) => `
    <tr>
      <td><strong>${esc(driver.name)}</strong><small>#${Number(driver.id)} · ${esc(driver.phone)}</small><small>${esc(driver.email)}</small></td>
      <td>${esc(driver.truck_type)}<small>${esc(driver.truck_reg)}</small></td>
      <td>${esc(driver.availability || 'offline')}</td>
      <td class="document-links">
        <a href="/api/admin/drivers/${Number(driver.id)}/truck-photo" target="_blank" rel="noopener">Truck photo</a>
        ${fileLink(driver.id_pdf, 'ID PDF')}
        ${fileLink(driver.passport_pdf, 'Passport PDF')}
      </td>
      <td>${Number(driver.verified) ? '<span class="badge good">Approved</span>' : `<button class="button approve-button" data-approve="${Number(driver.id)}" type="button">Approve driver</button>`}</td>
    </tr>`).join('') : '<tr><td colspan="5" class="empty">No driver accounts yet.</td></tr>';
  document.querySelectorAll('[data-approve]').forEach((button) => {
    button.onclick = async () => {
      button.disabled = true;
      try {
        await adminApi(`drivers/${button.dataset.approve}/approve`, { method: 'POST' });
        $('#driversMessage').textContent = 'Driver approved.';
        await refreshDashboard();
      } catch (error) {
        $('#driversMessage').textContent = error.message;
        button.disabled = false;
      }
    };
  });
}

async function loadTrips() {
  const rows = await adminApi('requests');
  $('#trips').innerHTML = rows.length ? rows.map((trip) => `
    <tr>
      <td><strong>#${Number(trip.id)}</strong><small>${esc(trip.truck_type)} · ${Number(trip.distance_km || 0).toFixed(1)} km</small><small>${esc(date(trip.created_at))}</small></td>
      <td>${esc(trip.customer_name)}<small>${esc(trip.customer_phone)}</small></td>
      <td>${esc(trip.driver_name || 'Not assigned')}<small>${esc(trip.driver_phone || '')}</small></td>
      <td>${esc(trip.pickup_addr || 'Pickup')}<small>to ${esc(trip.dest_addr || 'Destination')}</small></td>
      <td><span class="badge">${esc(trip.status)}</span></td>
      <td><span class="badge ${trip.payment_status === 'paid' ? 'good' : ''}">${esc(trip.payment_status)}</span><small>${esc(trip.payment_method || '—')}</small></td>
      <td>${money(trip.price)}<small>Commission ${money(trip.commission_amount)} (${Number(trip.commission_percent || 0)}%)</small><small>Driver ${money(trip.driver_amount)}</small></td>
    </tr>`).join('') : '<tr><td colspan="7" class="empty">No trips yet.</td></tr>';
}

async function loadAccounts() {
  const rows = await adminApi('users');
  $('#accounts').innerHTML = rows.length ? rows.map((account) => `
    <tr>
      <td><strong>${esc(account.name)}</strong><small>#${Number(account.id)}</small></td>
      <td><span class="badge">${esc(account.role)}</span></td>
      <td>${esc(account.email)}</td>
      <td>${esc(account.phone)}</td>
      <td>${esc(date(account.created_at))}</td>
    </tr>`).join('') : '<tr><td colspan="5" class="empty">No accounts yet.</td></tr>';
}

async function loadSettlements() {
  const data = await adminApi('settlements');
  payoutEnabled = Boolean(data.automaticPayoutEnabled);
  $('#settlements').innerHTML = data.rows.length ? data.rows.map((row) => {
    const payoutStatus = row.driver_payout_status || 'legacy';
    const payout = payoutStatus === 'paid'
      ? `<span class="badge good">Sent</span><small>${esc(row.driver_payout_receipt || 'Confirmed')}</small><small>To ${esc(row.driver_payout_phone || row.driver_phone || '')}</small>`
      : payoutStatus === 'processing' || payoutStatus === 'initiating'
        ? `<span class="badge">Processing</span><small>To ${esc(row.driver_payout_phone || '')}</small>`
        : payoutStatus === 'unknown'
          ? `<span class="badge warning-badge">Needs reconciliation</span><small>${esc(row.driver_payout_failure || 'Check Daraja transaction status before taking action.')}</small>`
          : payoutStatus === 'not_required'
            ? '<span class="badge">No driver share</span>'
            : payoutStatus === 'failed'
              ? `<span class="badge warning-badge">Failed</span><small>${esc(row.driver_payout_failure || 'Provider rejected payout.')}</small><button class="button payout-button" data-payout="${Number(row.id)}" type="button">Retry M-Pesa payout</button>`
              : payoutStatus === 'legacy'
                ? `<span class="badge">Pre-automation trip</span>${payoutEnabled && row.settlement_status === 'payable' ? `<button class="button payout-button" data-payout="${Number(row.id)}" type="button">Send M-Pesa payout</button>` : ''}`
                : payoutEnabled
                  ? '<span class="badge">Awaiting trigger</span>'
                  : '<span class="badge">B2C not configured</span>';
    const manualAction = row.settlement_status === 'payable' &&
      ['not_due', 'failed', 'legacy'].includes(payoutStatus)
      ? `<button class="button secondary manual-button" data-manual="${Number(row.id)}" type="button">Record manual payout</button>`
      : row.settlement_status === 'paid'
        ? `Settled<small>${row.settlement_reference ? esc(row.settlement_reference) : ''}</small>`
        : `<span class="badge">${esc(row.settlement_status || 'held')}</span>`;
    return `<tr>
      <td>#${Number(row.id)}<small>${esc(row.payment_method || 'payment')}</small></td>
      <td>${esc(row.driver_name || 'Not assigned')}<small>${esc(row.driver_phone || '')}</small></td>
      <td>${esc(row.status)}</td>
      <td>${money(row.price)}</td>
      <td>${money(row.commission_amount)} (${Number(row.commission_percent || 0)}%)</td>
      <td>${money(row.driver_amount)}</td>
      <td>${payout}</td>
      <td>${manualAction}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="8" class="empty">No collected trips yet.</td></tr>';

  document.querySelectorAll('[data-payout]').forEach((button) => {
    button.onclick = async () => {
      if (!window.confirm('Send the driver share to their M-Pesa phone now? Only continue if the trip is delivered and the customer payment is verified.')) return;
      button.disabled = true;
      try {
        await adminApi(`settlements/${button.dataset.payout}/payout`, { method: 'POST' });
        $('#settlementMessage').textContent = 'Payout request accepted by M-Pesa. Waiting for the final transaction callback.';
        await Promise.all([loadSettlements(), loadOverview()]);
      } catch (error) {
        $('#settlementMessage').textContent = error.message;
        button.disabled = false;
      }
    };
  });
  document.querySelectorAll('[data-manual]').forEach((button) => {
    button.onclick = async () => {
      const reference = window.prompt('Only after you have transferred the driver share, enter the M-Pesa or bank receipt/reference:');
      if (!reference || !reference.trim()) return;
      button.disabled = true;
      try {
        await adminApi(`settlements/${button.dataset.manual}/paid`, {
          method: 'POST', body: JSON.stringify({ reference: reference.trim() }),
        });
        $('#settlementMessage').textContent = 'Manual payout recorded.';
        await Promise.all([loadSettlements(), loadOverview()]);
      } catch (error) {
        $('#settlementMessage').textContent = error.message;
        button.disabled = false;
      }
    };
  });
}

async function loadOverview() {
  renderOverview(await adminApi('overview'));
}

async function refreshDashboard() {
  $('#refresh').disabled = true;
  try {
    await Promise.all([
      loadOverview(), loadSettings(), loadDrivers(), loadTrips(), loadAccounts(), loadSettlements(),
    ]);
    $('#lastUpdated').textContent = `Updated ${new Date().toLocaleTimeString()}`;
  } finally {
    $('#refresh').disabled = false;
  }
}

$('#loginForm').onsubmit = async (event) => {
  event.preventDefault();
  adminKey = $('#adminKey').value;
  $('#loginError').textContent = '';
  $('#loginButton').disabled = true;
  try {
    await adminApi('session', { method: 'POST', body: JSON.stringify({ key: adminKey }) });
    showDashboard();
    await refreshDashboard();
  } catch (error) {
    $('#loginError').textContent = error.message;
    lockDashboard();
  } finally {
    $('#loginButton').disabled = false;
  }
};

$('#logout').onclick = async () => {
  try {
    await fetch('/api/admin/session', { method: 'DELETE', credentials: 'same-origin' });
  } finally {
    lockDashboard();
  }
};

$('#refresh').onclick = () => {
  $('#dashboardMessage').textContent = '';
  refreshDashboard().catch((error) => {
    $('#dashboardMessage').textContent = error.message;
  });
};

$('#saveSettings').onclick = async () => {
  const button = $('#saveSettings');
  const message = $('#settingsMessage');
  const truckTypes = [...document.querySelectorAll('.price-row')].map((row) => ({
    id: row.dataset.truck,
    base: Number(row.querySelector('[data-price="base"]').value),
    perKm: Number(row.querySelector('[data-price="perKm"]').value),
  }));
  button.disabled = true;
  message.textContent = '';
  try {
    const result = await adminApi('settings', {
      method: 'PUT',
      body: JSON.stringify({ commissionPercent: Number($('#commissionPercent').value), truckTypes }),
    });
    $('#commissionPercent').value = result.commissionPercent;
    message.textContent = 'Saved. New trips will use these prices and commission.';
    await loadSettings();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
};

document.querySelectorAll('[data-tab]').forEach((button) => {
  button.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach((tab) => tab.classList.toggle('active', tab === button));
    document.querySelectorAll('.panel').forEach((panel) => panel.classList.toggle('hidden', panel.id !== `panel-${button.dataset.tab}`));
  };
});

document.querySelectorAll('[data-filter]').forEach((input) => {
  input.oninput = () => {
    const table = document.getElementById(input.dataset.filter);
    const query = input.value.toLocaleLowerCase();
    table.querySelectorAll('tbody tr').forEach((row) => {
      row.classList.toggle('hidden-row', !row.textContent.toLocaleLowerCase().includes(query));
    });
  };
});

fetch('/api/admin/session', { credentials: 'same-origin' })
  .then((response) => {
    if (!response.ok) return;
    showDashboard();
    return refreshDashboard();
  })
  .catch((error) => {
    $('#dashboardMessage').textContent = error.message;
  });
