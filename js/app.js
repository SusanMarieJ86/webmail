/**
 * app.js — Main application controller for KeyID Manager.
 * Handles all UI interactions, state, and API orchestration.
 */
import { generateKeypairHex, isValidKey } from './crypto.js';
import * as API from './api.js';

// ── State ───────────────────────────────────────
const state = {
  accounts: [],
  currentAccount: null,
  currentMessages: { email: [], sms: [] },
};

// ── DOM refs ────────────────────────────────────
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const dom = {
  loginScreen:    $('#login-screen'),
  mainScreen:     $('#main-screen'),
  loginForm:      $('#login-form'),
  loginError:     $('#login-error'),
  loginBtn:       $('#login-btn'),
  accountList:    $('#account-list'),
  lblEmail:       $('#lbl-email'),
  lblPhone:       $('#lbl-phone'),
  emailList:      $('#email-list'),
  smsList:        $('#sms-list'),
  emailViewer:    $('#email-viewer'),
  smsViewer:      $('#sms-viewer'),
  statusBar:      $('#status-bar'),
  themeToggle:    $('#theme-toggle'),
  toast:          $('#toast'),
};

// ── Init ────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  if (API.getToken()) {
    showMain();
    refreshAll();
  }
  bindEvents();
});

// ── Theme ───────────────────────────────────────
function initTheme() {
  const saved = localStorage.getItem('keyid_theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  dom.themeToggle.textContent = saved === 'dark' ? '☀️' : '🌙';
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('keyid_theme', next);
  dom.themeToggle.textContent = next === 'dark' ? '☀️' : '🌙';
}

// ── Toast ───────────────────────────────────────
let toastTimer;
function toast(msg, duration = 2500) {
  clearTimeout(toastTimer);
  dom.toast.textContent = msg;
  dom.toast.classList.add('show');
  dom.toast.classList.remove('hidden');
  toastTimer = setTimeout(() => {
    dom.toast.classList.remove('show');
    setTimeout(() => dom.toast.classList.add('hidden'), 300);
  }, duration);
}

// ── Status ──────────────────────────────────────
function status(msg) {
  dom.statusBar.textContent = msg;
}

// ── Navigation ──────────────────────────────────
function showMain() {
  dom.loginScreen.classList.add('hidden');
  dom.mainScreen.classList.remove('hidden');
}

function showLogin() {
  dom.mainScreen.classList.add('hidden');
  dom.loginScreen.classList.remove('hidden');
  API.logout();
}

// ── Event Binding ───────────────────────────────
function bindEvents() {
  // Login
  dom.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('#username').value.trim();
    const password = $('#password').value;
    if (!username || !password) return;
    dom.loginBtn.disabled = true;
    dom.loginBtn.textContent = '⏳ 登录中...';
    dom.loginError.classList.add('hidden');
    try {
      await API.login(username, password);
      showMain();
      await refreshAll();
    } catch (err) {
      dom.loginError.textContent = `❌ ${err.message}`;
      dom.loginError.classList.remove('hidden');
    } finally {
      dom.loginBtn.disabled = false;
      dom.loginBtn.textContent = '登 录';
    }
  });

  // Logout
  $('#logout-btn').addEventListener('click', () => {
    showLogin();
  });

  // Theme toggle
  dom.themeToggle.addEventListener('click', toggleTheme);

  // Create account
  $('#btn-create').addEventListener('click', createAccount);

  // Manual add
  $('#btn-manual').addEventListener('click', openManualModal);
  $('#manual-confirm').addEventListener('click', manualAdd);
  $('#manual-cancel').addEventListener('click', closeManualModal);
  $('#show-privkey').addEventListener('change', (e) => {
    $('#manual-privkey').type = e.target.checked ? 'text' : 'password';
  });

  // Delete
  $('#btn-delete').addEventListener('click', confirmDelete);
  $('#confirm-yes').addEventListener('click', doDelete);
  $('#confirm-no').addEventListener('click', () => $('#modal-confirm').classList.add('hidden'));

  // Import
  $('#btn-import').addEventListener('click', () => $('#import-file-input').click());
  $('#import-file-input').addEventListener('change', importCsv);

  // Export
  $('#btn-export').addEventListener('click', exportCsv);

  // Settings
  $('#btn-settings').addEventListener('click', openSettingsModal);
  $('#settings-save').addEventListener('click', saveSettings);
  $('#settings-cancel').addEventListener('click', closeSettingsModal);

  // Toggle phone type visibility
  $('#setting-auto-phone').addEventListener('change', (e) => {
    $('#phone-type-group').style.display = e.target.checked ? '' : 'none';
  });

  // Refresh
  $('#btn-refresh').addEventListener('click', refreshInbox);

  // Tab switching
  $$('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Copy chips
  dom.lblEmail.addEventListener('click', () => copyChip(dom.lblEmail));
  dom.lblPhone.addEventListener('click', () => copyChip(dom.lblPhone));

  // Close modals on backdrop click
  $$('.modal').forEach(m => {
    m.addEventListener('click', (e) => {
      if (e.target === m) m.classList.add('hidden');
    });
  });
}

// ── Account List Rendering ──────────────────────
function renderAccountList() {
  const list = dom.accountList;
  list.innerHTML = '';

  if (state.accounts.length === 0) {
    list.innerHTML = '<p class="placeholder-text">暂无账号，请创建或导入</p>';
    return;
  }

  state.accounts.forEach((acc, idx) => {
    const card = document.createElement('div');
    card.className = 'account-card';
    if (state.currentAccount && state.currentAccount.public_key === acc.public_key) {
      card.classList.add('active');
    }
    card.dataset.index = idx;

    const pkShort = acc.public_key.substring(0, 12) + '···';
    const email = acc.email || '🔲 未绑定';
    const phone = acc.phone || '🔲 未绑定';

    card.innerHTML = `
      <div class="acct-pk">🔐 ${pkShort}</div>
      <div class="acct-email">📧 ${escapeHtml(email)}</div>
      <div class="acct-phone">📱 ${escapeHtml(phone)}</div>
    `;

    card.addEventListener('dblclick', () => selectAccount(idx));
    list.appendChild(card);
  });
}

// ── Account Selection ───────────────────────────
async function selectAccount(idx) {
  const acc = state.accounts[idx];
  if (!acc) return;
  state.currentAccount = acc;
  renderAccountList();
  updateInfoChips(acc);
  await refreshInbox();
}

function updateInfoChips(acc) {
  dom.lblEmail.textContent = `📧 邮箱: ${acc.email || '--'}`;
  dom.lblPhone.textContent = `📱 手机: ${acc.phone || '--'}`;
}

// ── Create Account ──────────────────────────────
async function createAccount() {
  const btn = $('#btn-create');
  btn.disabled = true;
  btn.textContent = '⏳ 创建中...';
  status('✨ 正在生成密钥并创建账号...');

  try {
    const keys = await generateKeypairHex();
    const result = await API.createAccount(keys.public_key, keys.private_key);
    toast('✅ 账号创建成功');
    await loadAccounts();
    // Auto-select new account
    const idx = state.accounts.findIndex(a => a.public_key === result.public_key);
    if (idx >= 0) await selectAccount(idx);
  } catch (err) {
    toast(`❌ 创建失败: ${err.message}`, 4000);
  } finally {
    btn.disabled = false;
    btn.textContent = '✨ 创建账号';
    status('👋 就绪');
  }
}

// ── Manual Add ──────────────────────────────────
function openManualModal() {
  $('#modal-manual').classList.remove('hidden');
  $('#manual-pubkey').value = '';
  $('#manual-privkey').value = '';
  $('#manual-error').classList.add('hidden');
  $('#manual-pubkey').focus();
}

function closeManualModal() {
  $('#modal-manual').classList.add('hidden');
}

async function manualAdd() {
  const pubkey = $('#manual-pubkey').value.trim();
  const privkey = $('#manual-privkey').value.trim();
  const errEl = $('#manual-error');

  if (!isValidKey(pubkey) || !isValidKey(privkey)) {
    errEl.textContent = '❌ 公钥和私钥必须是64位十六进制字符串';
    errEl.classList.remove('hidden');
    return;
  }

  try {
    await API.createAccount(pubkey, privkey);
    closeManualModal();
    toast('🔑 账号已添加');
    await refreshAll();
  } catch (err) {
    errEl.textContent = `❌ ${err.message}`;
    errEl.classList.remove('hidden');
  }
}

// ── Delete ──────────────────────────────────────
function confirmDelete() {
  if (!state.currentAccount) {
    toast('👉 请先选择一个账号');
    return;
  }
  const acc = state.currentAccount;
  $('#confirm-msg').textContent =
    `确定要删除以下账号吗？\n📧 ${acc.email || '无邮箱'}\n📱 ${acc.phone || '无手机'}\n🔐 ${acc.public_key.substring(0, 20)}...`;
  $('#modal-confirm').classList.remove('hidden');
}

async function doDelete() {
  const acc = state.currentAccount;
  if (!acc) return;
  $('#modal-confirm').classList.add('hidden');
  try {
    await API.deleteAccount(acc.public_key);
    state.currentAccount = null;
    state.currentMessages = { email: [], sms: [] };
    clearInbox();
    updateInfoChips({ email: null, phone: null });
    await loadAccounts();
    toast('🗑️ 账号已删除');
  } catch (err) {
    toast(`❌ 删除失败: ${err.message}`, 4000);
  }
}

// ── Import CSV ──────────────────────────────────
async function importCsv(e) {
  const file = e.target.files[0];
  if (!file) return;
  status('📥 正在导入...');
  try {
    const result = await API.importCsv(file);
    toast(`📥 导入完成: ${result.added} 条新增, ${result.skipped} 条跳过`);
    await refreshAll();
  } catch (err) {
    toast(`❌ 导入失败: ${err.message}`, 4000);
  } finally {
    status('👋 就绪');
    // Reset input so same file can be re-imported
    $('#import-file-input').value = '';
  }
}

// ── Export CSV ──────────────────────────────────
function exportCsv() {
  const token = API.getToken();
  if (!token) return;
  // Open download in new tab with auth header? Better to use a blob download
  const url = API.getExportUrl();
  fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
    .then(r => r.blob())
    .then(blob => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'keyid_accounts.csv';
      a.click();
      URL.revokeObjectURL(a.href);
      toast('📤 导出完成');
    })
    .catch(err => toast(`❌ 导出失败: ${err.message}`));
}

// ── Settings ────────────────────────────────────
async function openSettingsModal() {
  $('#modal-settings').classList.remove('hidden');
  try {
    const s = await API.getSettings();
    $('#setting-auto-phone').checked = s.auto_phone;
    const radio = document.querySelector(`input[name="phone_type"][value="${s.phone_type}"]`);
    if (radio) radio.checked = true;
    $('#phone-type-group').style.display = s.auto_phone ? '' : 'none';
  } catch (err) {
    toast(`⚠️ 无法加载设置: ${err.message}`);
  }
}

function closeSettingsModal() {
  $('#modal-settings').classList.add('hidden');
}

async function saveSettings() {
  const autoPhone = $('#setting-auto-phone').checked;
  const phoneType = document.querySelector('input[name="phone_type"]:checked')?.value || 'long';
  try {
    await API.updateSettings({ auto_phone: autoPhone, phone_type: phoneType });
    closeSettingsModal();
    toast('💾 设置已保存');
  } catch (err) {
    toast(`❌ 保存失败: ${err.message}`);
  }
}

// ── Inbox ───────────────────────────────────────
async function refreshInbox() {
  if (!state.currentAccount) {
    toast('👉 请先选择一个账号');
    return;
  }
  status('🔄 正在刷新消息...');
  const pk = state.currentAccount.public_key;

  try {
    const [emailData, smsData] = await Promise.all([
      API.getInbox(pk, 'email'),
      API.getInbox(pk, 'sms'),
    ]);
    state.currentMessages.email = emailData.messages || [];
    state.currentMessages.sms = smsData.messages || [];
    renderMessageList(dom.emailList, state.currentMessages.email, 'email');
    renderMessageList(dom.smsList, state.currentMessages.sms, 'sms');
    status('✅ 消息已刷新');
  } catch (err) {
    status(`⚠️ 刷新失败: ${err.message}`);
    toast(`⚠️ ${err.message}`, 3000);
  }
}

function renderMessageList(container, messages, channel) {
  container.innerHTML = '';

  if (!messages.length) {
    container.innerHTML = '<p class="placeholder-text">📭 暂无消息</p>';
    return;
  }

  messages.forEach((msg, idx) => {
    const el = document.createElement('div');
    el.className = 'msg-item';
    el.dataset.idx = idx;
    el.dataset.channel = channel;

    const icon = channel === 'email' ? '📧' : '💬';
    const readIcon = msg.isRead ? '📬' : '📭';
    const subject = msg.subject || '📭 无主题';
    const from = msg.from || '未知';
    const date = (msg.createdAt || '').substring(0, 19).replace('T', ' ');

    el.innerHTML = `
      <div class="msg-subject">${icon} ${readIcon} ${escapeHtml(subject)}</div>
      <div class="msg-meta">👤 ${escapeHtml(from)}  ⏰ ${date}</div>
    `;

    el.addEventListener('click', () => {
      // Highlight
      container.querySelectorAll('.msg-item').forEach(e => e.classList.remove('selected'));
      el.classList.add('selected');
      // Show content
      showMessage(msg, channel);
    });

    container.appendChild(el);
  });
}

function showMessage(msg, channel) {
  const viewer = channel === 'email' ? dom.emailViewer : dom.smsViewer;

  if (channel === 'email') {
    const html = msg.htmlBody || msg.body || '';
    if (html) {
      viewer.innerHTML = `<div class="msg-viewer-content">${html}</div>`;
    } else {
      viewer.innerHTML = '<p class="placeholder-text">📭 无内容</p>';
    }
  } else {
    viewer.innerHTML = `<div class="msg-viewer-content" style="white-space:pre-wrap">${escapeHtml(msg.body || '💬 无内容')}</div>`;
  }
}

function clearInbox() {
  dom.emailList.innerHTML = '<p class="placeholder-text">📭 请先选择账号</p>';
  dom.smsList.innerHTML = '<p class="placeholder-text">📭 请先选择账号</p>';
  dom.emailViewer.innerHTML = '<p class="placeholder-text">📄 点击邮件查看详情</p>';
  dom.smsViewer.innerHTML = '<p class="placeholder-text">📄 点击短信查看详情</p>';
}

// ── Tab Switching ───────────────────────────────
function switchTab(name) {
  $$('.tab-btn').forEach(b => b.classList.remove('active'));
  $$('.tab-content').forEach(c => c.classList.remove('active'));
  document.querySelector(`.tab-btn[data-tab="${name}"]`).classList.add('active');
  document.getElementById(`tab-${name}`).classList.add('active');
}

// ── Copy to Clipboard ──────────────────────────
async function copyChip(el) {
  const text = el.textContent;
  const value = text.includes(':') ? text.split(':')[1].trim() : text;
  if (!value || value === '--' || value.includes('获取') || value.includes('同步')) return;

  try {
    await navigator.clipboard.writeText(value);
    el.classList.add('copied');
    toast(`📋 已复制: ${value}`);
    setTimeout(() => el.classList.remove('copied'), 1500);
  } catch {
    toast('⚠️ 复制失败', 2000);
  }
}

// ── Utility ─────────────────────────────────────
function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

async function loadAccounts() {
  try {
    state.accounts = await API.listAccounts();
    renderAccountList();
  } catch (err) {
    if (err.message.includes('Unauthorized')) {
      showLogin();
    } else {
      toast(`⚠️ 加载账号失败: ${err.message}`);
    }
  }
}

async function refreshAll() {
  await loadAccounts();
  if (state.currentAccount) {
    updateInfoChips(state.currentAccount);
    await refreshInbox();
  }
}
