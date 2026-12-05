/* Intervention Planner — 4-Column Kanban Board with localStorage Persistence */

import { getSupportiveActions, TIER_GLYPH } from './labels.js';
import { navigate } from './router.js';
import { clearPlanner, getState, removePlannerCard, savePlannerNoteQuiet, upsertPlannerCard } from './state.js';

const COLUMNS = [
  { id: 'to_contact', title: 'To contact' },
  { id: 'contacted', title: 'Contacted' },
  { id: 'follow_up', title: 'Follow-up' },
  { id: 'resolved', title: 'Resolved' }
];

let draggedId = null;

export function addStudentToPlanner(student, actionText = '') {
  const st = getState();
  const existing = st.planner[student.student_id];
  const suggested = actionText
    ? [actionText]
    : getSupportiveActions(student).map((a) => a.title);

  upsertPlannerCard(student.student_id, {
    status: existing?.status || 'to_contact',
    notes: existing?.notes || (suggested.length ? `Plan: ${suggested[0]}` : ''),
    dueDate: existing?.dueDate || '',
    actions: existing?.actions?.length ? existing.actions : suggested
  });
}

export function renderPlannerView({ onOpenStudent, onToast } = {}) {
  const root = document.getElementById('planner-root');
  if (!root) return;
  root.replaceChildren();

  const st = getState();
  const cards = Object.values(st.planner || {});
  const byId = new Map(st.cohort.map((c) => [c.student_id, c]));

  // Quick Add Bar
  const quickBar = document.createElement('div');
  quickBar.className = 'card';
  quickBar.style.marginBottom = 'var(--space-5)';
  quickBar.style.display = 'flex';
  quickBar.style.flexWrap = 'wrap';
  quickBar.style.alignItems = 'center';
  quickBar.style.gap = '10px';
  quickBar.style.justifyContent = 'space-between';

  const leftAdd = document.createElement('div');
  leftAdd.style.display = 'flex';
  leftAdd.style.flexWrap = 'wrap';
  leftAdd.style.alignItems = 'center';
  leftAdd.style.gap = '8px';

  if (st.cohort.length) {
    const sel = document.createElement('select');
    sel.id = 'planner-add-select';
    sel.name = 'planner_add_student';
    sel.className = 'input-control';
    sel.setAttribute('aria-label', 'Select student to add to intervention planner');
    [...st.cohort]
      .sort((a, b) => b.risk_score - a.risk_score)
      .forEach((s) => {
        const opt = document.createElement('option');
        opt.value = s.student_id;
        opt.textContent = `${s.student_id} (${s.risk_tier} · ${s.risk_score.toFixed(2)})`;
        sel.appendChild(opt);
      });
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-primary btn-sm';
    addBtn.textContent = '+ Add to To contact';
    addBtn.addEventListener('click', () => {
      const target = byId.get(sel.value);
      if (target) {
        addStudentToPlanner(target);
        onToast && onToast(`Added ${target.student_id} to planner.`, 'ok');
      }
    });
    leftAdd.append(sel, addBtn);
  } else {
    const manualInput = document.createElement('input');
    manualInput.id = 'planner-manual-id';
    manualInput.name = 'planner_manual_id';
    manualInput.type = 'text';
    manualInput.className = 'input-control';
    manualInput.placeholder = 'Enter student ID…';
    manualInput.setAttribute('aria-label', 'Student ID');
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-primary btn-sm';
    addBtn.textContent = '+ Add card';
    addBtn.addEventListener('click', () => {
      const val = manualInput.value.trim();
      if (!val) return;
      upsertPlannerCard(val, { status: 'to_contact', notes: '', dueDate: '' });
      manualInput.value = '';
    });
    leftAdd.append(manualInput, addBtn);
  }

  const privacyNote = document.createElement('span');
  privacyNote.className = 'chip';
  privacyNote.textContent = '🔒 Stored locally in this browser only';

  quickBar.append(leftAdd, privacyNote);
  root.appendChild(quickBar);

  // Kanban 4 Columns
  const board = document.createElement('div');
  board.className = 'kanban-board';

  COLUMNS.forEach((col, colIdx) => {
    const colCards = cards
      .filter((c) => c.status === col.id)
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    const colEl = document.createElement('section');
    colEl.className = 'kanban-col';
    colEl.setAttribute('aria-label', `${col.title} column`);

    colEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      colEl.classList.add('drop-active');
    });
    colEl.addEventListener('dragleave', () => colEl.classList.remove('drop-active'));
    colEl.addEventListener('drop', (e) => {
      e.preventDefault();
      colEl.classList.remove('drop-active');
      const id = draggedId || e.dataTransfer.getData('text/plain');
      if (id) {
        upsertPlannerCard(id, { status: col.id });
        draggedId = null;
      }
    });

    const head = document.createElement('div');
    head.className = 'kanban-col-head';
    const title = document.createElement('span');
    title.textContent = col.title;
    const count = document.createElement('span');
    count.className = 'chip tabular';
    count.textContent = String(colCards.length);
    head.append(title, count);
    colEl.appendChild(head);

    if (!colCards.length) {
      const empty = document.createElement('p');
      empty.style.fontSize = 'var(--text-xs)';
      empty.style.color = 'var(--ink-muted)';
      empty.style.padding = '12px 6px';
      empty.textContent = 'No students in this stage yet.';
      colEl.appendChild(empty);
    }

    colCards.forEach((item) => {
      const student = byId.get(item.id);
      const card = document.createElement('article');
      card.className = 'kanban-card';
      card.draggable = true;

      card.addEventListener('dragstart', (e) => {
        draggedId = item.id;
        e.dataTransfer.setData('text/plain', item.id);
        e.dataTransfer.effectAllowed = 'move';
      });
      card.addEventListener('dragend', () => {
        draggedId = null;
      });

      const top = document.createElement('div');
      top.style.display = 'flex';
      top.style.justifyContent = 'space-between';
      top.style.alignItems = 'center';
      top.style.gap = '6px';

      const idBtn = document.createElement('button');
      idBtn.type = 'button';
      idBtn.className = 'btn btn-ghost btn-sm mono';
      idBtn.style.padding = '2px 6px';
      idBtn.textContent = item.id;
      idBtn.addEventListener('click', () => {
        if (student && onOpenStudent) {
          onOpenStudent(student.student_id);
        } else {
          navigate('student', item.id);
        }
      });

      const rightTop = document.createElement('div');
      rightTop.style.display = 'flex';
      rightTop.style.alignItems = 'center';
      rightTop.style.gap = '4px';

      if (student) {
        const pill = document.createElement('span');
        pill.className = `tier-pill ${student.risk_tier}`;
        pill.textContent = `${TIER_GLYPH[student.risk_tier]} ${student.risk_score.toFixed(2)}`;
        rightTop.appendChild(pill);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-ghost btn-sm';
      delBtn.style.padding = '2px 6px';
      delBtn.setAttribute('aria-label', `Remove ${item.id} from planner`);
      delBtn.textContent = '✕';
      delBtn.addEventListener('click', () => removePlannerCard(item.id));
      rightTop.appendChild(delBtn);

      top.append(idBtn, rightTop);

      const dueRow = document.createElement('label');
      dueRow.style.display = 'flex';
      dueRow.style.alignItems = 'center';
      dueRow.style.justifyContent = 'space-between';
      dueRow.style.gap = '8px';
      dueRow.style.fontSize = 'var(--text-xs)';
      dueRow.style.color = 'var(--ink-muted)';
      const dueSpan = document.createElement('span');
      dueSpan.textContent = 'Check-in date';
      const dueInput = document.createElement('input');
      dueInput.id = `plan-date-${item.id}`;
      dueInput.name = `plan_date_${item.id}`;
      dueInput.type = 'date';
      dueInput.className = 'input-control';
      dueInput.style.minHeight = '28px';
      dueInput.style.padding = '2px 6px';
      dueInput.style.fontSize = 'var(--text-xs)';
      dueInput.value = item.dueDate || '';
      dueInput.addEventListener('change', () => upsertPlannerCard(item.id, { dueDate: dueInput.value }));
      dueRow.append(dueSpan, dueInput);

      const notes = document.createElement('textarea');
      notes.id = `plan-note-${item.id}`;
      notes.name = `plan_note_${item.id}`;
      notes.className = 'kanban-notes';
      notes.placeholder = 'Supportive notes & next steps…';
      notes.setAttribute('aria-label', `Support notes for ${item.id}`);
      notes.value = item.notes || '';
      notes.addEventListener('input', () => savePlannerNoteQuiet(item.id, notes.value));
      notes.addEventListener('change', () => upsertPlannerCard(item.id, { notes: notes.value }));

      const moveBar = document.createElement('div');
      moveBar.style.display = 'flex';
      moveBar.style.justifyContent = 'space-between';
      moveBar.style.gap = '6px';

      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'btn btn-ghost btn-sm';
      prevBtn.disabled = colIdx === 0;
      prevBtn.textContent = '← Back';
      prevBtn.addEventListener('click', () => {
        if (colIdx > 0) upsertPlannerCard(item.id, { status: COLUMNS[colIdx - 1].id });
      });

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'btn btn-secondary btn-sm';
      nextBtn.disabled = colIdx === COLUMNS.length - 1;
      nextBtn.textContent = 'Next →';
      nextBtn.addEventListener('click', () => {
        if (colIdx < COLUMNS.length - 1) upsertPlannerCard(item.id, { status: COLUMNS[colIdx + 1].id });
      });

      moveBar.append(prevBtn, nextBtn);
      card.append(top, dueRow, notes, moveBar);
      colEl.appendChild(card);
    });

    board.appendChild(colEl);
  });

  root.appendChild(board);

  const clearBtn = document.getElementById('planner-clear-btn');
  if (clearBtn) {
    clearBtn.onclick = () => {
      if (!Object.keys(getState().planner).length) return;
      clearPlanner();
      onToast && onToast('Cleared all planner cards from browser storage.', 'info');
    };
  }
}
