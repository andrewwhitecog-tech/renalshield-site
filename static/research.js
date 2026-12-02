(() => {
  'use strict';

  function init() {
    const searchInput = document.getElementById('search');
    const filterPills = document.querySelectorAll('.filter-pills .pill');
    const cards = Array.from(document.querySelectorAll('.research-card'));
    const entryCount = document.getElementById('entry-count');
    const cardsGrid = document.getElementById('cards-grid');

    if (!cardsGrid || cards.length === 0) return;

    let noResultsEl = document.getElementById('no-results');
    if (!noResultsEl) {
      noResultsEl = document.createElement('div');
      noResultsEl.id = 'no-results';
      noResultsEl.className = 'no-results';
      noResultsEl.hidden = true;
      noResultsEl.innerHTML = '<p><strong>No research advances match your search or filter.</strong></p><p>Try adjusting your search terms or selecting &ldquo;All&rdquo; to view all tracked entries.</p>';
      cardsGrid.appendChild(noResultsEl);
    }

    let activeFilter = 'all';

    // Precompute lowercase search text for each card
    const cardData = cards.map(card => {
      const tags = (card.getAttribute('data-tags') || '').toLowerCase();
      const text = card.textContent.toLowerCase();
      const isRecruiting = card.querySelector('.status-recruiting') !== null || tags.includes('recruiting');
      return {
        card,
        tags,
        text,
        isRecruiting
      };
    });

    function applyFilter() {
      const rawQuery = searchInput ? searchInput.value.trim().toLowerCase() : '';
      const tokens = rawQuery.length > 0 ? rawQuery.split(/\s+/) : [];
      let visibleCount = 0;

      cardData.forEach(item => {
        let matchesCategory = true;
        if (activeFilter === 'recruiting') {
          matchesCategory = item.isRecruiting;
        } else if (activeFilter === 'transplant') {
          matchesCategory = item.tags.includes('transplant') || item.text.includes('transplant');
        } else if (activeFilter === 'dialysis') {
          matchesCategory = item.tags.includes('dialysis') || item.text.includes('dialysis') || item.tags.includes('hdf') || item.text.includes('hemodiafiltration');
        } else if (activeFilter === 'xenotransplant') {
          matchesCategory = item.tags.includes('xeno') || item.text.includes('xenotransplant') || item.text.includes('xenokidney');
        }

        let matchesSearch = true;
        if (tokens.length > 0) {
          matchesSearch = tokens.every(tok => item.tags.includes(tok) || item.text.includes(tok));
        }

        const isVisible = matchesCategory && matchesSearch;
        item.card.hidden = !isVisible;
        if (isVisible) visibleCount++;
      });

      if (entryCount) {
        if (visibleCount === cards.length) {
          entryCount.textContent = `Showing all ${visibleCount} research entries`;
        } else if (visibleCount === 1) {
          entryCount.textContent = 'Showing 1 matching research entry';
        } else if (visibleCount > 1) {
          entryCount.textContent = `Showing ${visibleCount} matching research entries`;
        } else {
          entryCount.textContent = 'No matching research entries found';
        }
      }

      if (noResultsEl) {
        noResultsEl.hidden = visibleCount > 0;
      }
    }

    // Filter pills
    filterPills.forEach(pill => {
      pill.addEventListener('click', () => {
        filterPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        activeFilter = pill.getAttribute('data-filter') || 'all';
        applyFilter();
      });
    });

    // Search input
    if (searchInput) {
      searchInput.addEventListener('input', applyFilter);
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          searchInput.value = '';
          applyFilter();
        }
      });
    }

    // Initial pass
    applyFilter();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
