(() => {
  'use strict';

  function init() {
    const btnPrintTop = document.getElementById('btn-print');
    const btnPrintBottom = document.getElementById('btn-print-bottom');
    const btnSelectAll = document.getElementById('btn-select-all');
    const btnClear = document.getElementById('btn-clear');
    const btnAddRow = document.getElementById('btn-add-row');
    const tableBody = document.querySelector('#actions-table tbody');

    function triggerPrint() {
      window.print();
    }

    if (btnPrintTop) btnPrintTop.addEventListener('click', triggerPrint);
    if (btnPrintBottom) btnPrintBottom.addEventListener('click', triggerPrint);

    if (btnSelectAll) {
      btnSelectAll.addEventListener('click', () => {
        document.querySelectorAll('input[name="q"]').forEach(cb => { cb.checked = true; });
      });
    }

    if (btnClear) {
      btnClear.addEventListener('click', () => {
        document.querySelectorAll('input[name="q"]').forEach(cb => { cb.checked = false; });
      });
    }

    if (btnAddRow && tableBody) {
      btnAddRow.addEventListener('click', () => {
        const row = document.createElement('tr');
        const count = tableBody.children.length + 1;
        row.innerHTML = `
          <td><input type="text" placeholder="e.g. Action item description" aria-label="Action ${count}"></td>
          <td><input type="text" placeholder="Clinician / Coordinator" aria-label="Responsible ${count}"></td>
          <td><input type="text" placeholder="Date" aria-label="Due date ${count}"></td>
          <td><input type="text" placeholder="Pending" aria-label="Status ${count}"></td>
          <td class="action-col"><button type="button" class="btn-remove" aria-label="Remove row">x</button></td>
        `;
        tableBody.appendChild(row);
        attachRowRemover(row);
      });
    }

    function attachRowRemover(row) {
      const btn = row.querySelector('.btn-remove');
      if (btn) {
        btn.addEventListener('click', () => {
          row.remove();
        });
      }
    }

    if (tableBody) {
      tableBody.querySelectorAll('tr').forEach(attachRowRemover);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
