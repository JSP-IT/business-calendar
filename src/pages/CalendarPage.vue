<script setup>
// The calendar: the planning wheel and the year, quarter and month views, filters, upcoming deadlines and exports. In
// server mode with the suite's agendas, the other apps' deadlines can be shown on top as a read-only layer; with
// SUITE_TASK_URLS, an occurrence can be sent as a task to another app, whose status comes back here.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CalendarPlus, ChevronLeft, ChevronRight, FileDown, CalendarArrowDown, LoaderCircle } from '@lucide/vue';
import { daysInMonth, today as todayIso, toIso } from '../domain/dates.js';
import { newActivity } from '../domain/defaults.js';
import { emptyFilter, matchesActivity, occurrencesIn, progress, upcoming } from '../domain/plan.js';
import { writeCalendar } from '../io/ics.js';
import { download, fileName } from '../files.js';
import { language, months, monthsShort, t } from '../i18n/index.js';
import { notify } from '../notify.js';
import { canEdit, isServer, signInUrl } from '../session.js';
import { createSuiteLayer } from '../suite-layer.js';
import { hasOpenTasks, refreshTaskStatus, STATUS_INTERVAL_MS, tasksAvailable, tasksOf } from '../suite-tasks.js';
import { occurrences } from '../domain/recurrence.js';
import ActivityDialog from '../components/ActivityDialog.vue';
import FilterBar from '../components/FilterBar.vue';
import MonthView from '../components/MonthView.vue';
import PeriodList from '../components/PeriodList.vue';
import PlanningWheel from '../components/PlanningWheel.vue';
import SuiteItemDialog from '../components/SuiteItemDialog.vue';
import UpcomingPanel from '../components/UpcomingPanel.vue';

const props = defineProps({ store: { type: Object, required: true } });
const state = props.store.state;

const VIEWS = ['wheel', 'year', 'quarter', 'month'];
const today = ref(todayIso());
const initial = today.value.split('-').map(Number);
const view = ref('wheel');
const year = ref(initial[0]);
const month = ref(initial[1]);
const quarter = ref(Math.ceil(initial[1] / 3));
const filter = ref(emptyFilter());
const dialog = ref(null);
const exporting = ref(false);

function refreshToday() {
  today.value = todayIso();
}

// Tasks in other apps (server mode with SUITE_TASK_URLS): when an editor opens the calendar or comes back to it, the
// server is asked to check the tasks that may still change (each at most once a minute), and the plan is loaded again
// when one has changed: a done task has marked its occurrence done.
let tasksAskedAt = -Infinity;
async function refreshTasks() {
  if (!tasksAvailable() || !hasOpenTasks(state.suiteTasks)) return;
  const now = Date.now();
  if (now - tasksAskedAt < STATUS_INTERVAL_MS) return;
  tasksAskedAt = now;
  if (await refreshTaskStatus(language.value)) await props.store.refresh();
}

function onFocus() {
  refreshToday();
  void refreshTasks();
}

// A link from another app to an occurrence (#/activity/<id>/<date>, the source of a task) opens it.
const OCCURRENCE_LINK = /^#\/activity\/([A-Za-z0-9_-]{1,64})\/(\d{4}-\d{2}-\d{2})$/;
function openLinked() {
  const m = OCCURRENCE_LINK.exec(window.location.hash);
  if (!m) return;
  window.history.replaceState(null, '', '#/');
  const [, id, date] = m;
  const activity = state.activities.find((a) => a.id === id);
  if (!activity || occurrences(activity, date, date).length === 0) {
    notify(t('tasks.linkGone'), 'info');
    return;
  }
  const [y, mo] = date.split('-').map(Number);
  year.value = y;
  month.value = mo;
  quarter.value = Math.ceil(mo / 3);
  dialog.value = { activity, occurrenceDate: date, isNew: false };
}

onMounted(() => {
  window.addEventListener('focus', onFocus);
  window.addEventListener('hashchange', openLinked);
  openLinked();
  void refreshTasks();
});
onBeforeUnmount(() => {
  window.removeEventListener('focus', onFocus);
  window.removeEventListener('hashchange', openLinked);
});

const personName = (id) => state.persons.find((p) => p.id === id)?.name ?? '';
const categoryName = (id) => state.categories.find((c) => c.id === id)?.name ?? '';

const range = computed(() => {
  if (view.value === 'quarter') {
    const first = (quarter.value - 1) * 3 + 1;
    return { from: toIso(year.value, first, 1), to: toIso(year.value, first + 2, daysInMonth(year.value, first + 2)) };
  }
  if (view.value === 'month') return { from: toIso(year.value, month.value, 1), to: toIso(year.value, month.value, daysInMonth(year.value, month.value)) };
  return { from: `${year.value}-01-01`, to: `${year.value}-12-31` };
});

const list = computed(() => occurrencesIn(state.activities, range.value.from, range.value.to, filter.value));

// The layer of other apps' deadlines: only the range shown is asked, after the plan is drawn, and the answer is added
// when it comes. It is never part of the plan, so saving, backups and exports never see it.
const layer = createSuiteLayer();
const layerDialog = ref(null);
watch([range, () => layer.state.on, language], ([r]) => void layer.show(r.from, r.to, language.value), { immediate: true });
const layerItems = computed(() => (layer.state.on ? layer.state.items.filter((i) => i.date >= range.value.from && i.date <= range.value.to) : []));
const stats = computed(() => progress(state.activities, range.value.from, range.value.to, filter.value));
const attention = computed(() => upcoming(state.activities, today.value, state.settings.upcomingDays, { ...filter.value, status: 'all' }));
const quarterMonths = computed(() => [1, 2, 3].map((i) => (quarter.value - 1) * 3 + i));
const visibleCategories = computed(() => (filter.value.categories.length ? state.categories.filter((c) => filter.value.categories.includes(c.id)) : state.categories));

const heading = computed(() => {
  if (view.value === 'quarter') return t('calendar.quarterTitle', { quarter: quarter.value, year: year.value });
  if (view.value === 'month') return `${months()[month.value - 1]} ${year.value}`;
  return String(year.value);
});

function move(step) {
  if (view.value === 'month') {
    const m = month.value + step;
    year.value += m < 1 ? -1 : m > 12 ? 1 : 0;
    month.value = ((m + 11) % 12) + 1;
    quarter.value = Math.ceil(month.value / 3);
  } else if (view.value === 'quarter') {
    const q = quarter.value + step;
    year.value += q < 1 ? -1 : q > 4 ? 1 : 0;
    quarter.value = ((q + 3) % 4) + 1;
    month.value = (quarter.value - 1) * 3 + 1;
  } else {
    year.value = Math.min(2200, Math.max(1900, year.value + step));
  }
}

function goToday() {
  refreshToday();
  const [y, m] = today.value.split('-').map(Number);
  year.value = y;
  month.value = m;
  quarter.value = Math.ceil(m / 3);
}

function showMonth(m) {
  month.value = m;
  quarter.value = Math.ceil(m / 3);
  view.value = 'month';
}

function showQuarter(q) {
  quarter.value = q;
  month.value = (q - 1) * 3 + 1;
  view.value = 'quarter';
}

function onViewKey(e, i) {
  const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
  if (next === null) return;
  e.preventDefault();
  view.value = VIEWS[(next + VIEWS.length) % VIEWS.length];
  document.getElementById(`view-${view.value}`)?.focus();
}

// Activities

function open(o) {
  const activity = state.activities.find((a) => a.id === o.activity.id);
  if (activity) dialog.value = { activity, occurrenceDate: o.date, isNew: false };
}

function create(date) {
  const target = date ?? (today.value.startsWith(String(year.value)) ? today.value : range.value.from);
  const categoryId = filter.value.categories[0] ?? state.categories[0]?.id ?? '';
  const personId = filter.value.person && filter.value.person !== '-' ? filter.value.person : '';
  dialog.value = { activity: newActivity({ date: target, categoryId, personId }), occurrenceDate: '', isNew: true };
}

function save(activity) {
  props.store.saveActivity(activity);
  notify(dialog.value.isNew ? t('notice.activityAdded', { title: activity.title }) : t('notice.activitySaved', { title: activity.title }), 'success');
  dialog.value = null;
}

function remove() {
  const { activity } = dialog.value;
  props.store.deleteActivity(activity.id);
  notify(t('notice.activityDeleted', { title: activity.title }));
  dialog.value = null;
}

function toggle(o, done) {
  props.store.setDone(o.activity.id, o.date, done);
}

function toggleInDialog(done) {
  props.store.setDone(dialog.value.activity.id, dialog.value.occurrenceDate, done);
}

/** The tasks in other apps of the occurrence open in the dialog (server mode). */
const dialogTasks = computed(() =>
  dialog.value && !dialog.value.isNew && isServer() ? tasksOf(state.suiteTasks, dialog.value.activity.id, dialog.value.occurrenceDate) : [],
);

function taskSent(result) {
  props.store.setSuiteTask(result.task);
  notify(t('tasks.notice', { app: result.appName }), 'success');
}

// Exports

function filterText() {
  const parts = [];
  if (filter.value.categories.length) parts.push(filter.value.categories.map(categoryName).join(', '));
  if (filter.value.person === '-') parts.push(t('filter.unassigned'));
  else if (filter.value.person) parts.push(personName(filter.value.person));
  if (filter.value.status !== 'all') parts.push(t(`filter.${filter.value.status}`));
  return parts.length ? `${t('export.filtered')}: ${parts.join(' / ')}` : '';
}

async function exportPdf() {
  exporting.value = true;
  try {
    const { renderPdf } = await import('../export/pdf.js');
    const bytes = await renderPdf({
      year: year.value,
      occurrences: occurrencesIn(state.activities, `${year.value}-01-01`, `${year.value}-12-31`, filter.value),
      categories: visibleCategories.value,
      personName,
      labels: {
        title: t('export.pdfTitle'),
        months: months(),
        monthsShort: monthsShort(),
        done: t('status.done'),
        progress: t('wheel.progress'),
        overdue: t('status.overdue'),
        deadline: t('activity.deadline'),
        activity: t('export.activity'),
        empty: t('export.empty'),
        page: t('export.page'),
      },
      language: language.value,
      filterText: filterText(),
      today: today.value,
    });
    download(bytes, fileName(`${t('export.pdfTitle')}-${year.value}`, 'pdf'), 'application/pdf');
    notify(t('notice.pdfReady'), 'success');
  } catch {
    notify(t('notice.exportFailed'), 'error');
  } finally {
    exporting.value = false;
  }
}

function exportIcs() {
  const activities = state.activities.filter((a) => matchesActivity(a, filter.value));
  const text = writeCalendar(activities, {
    name: t('export.pdfTitle'),
    categoryName,
    personName,
    labels: { responsible: t('activity.person'), deadline: t('activity.deadline') },
  });
  download(text, fileName(t('export.pdfTitle'), 'ics'), 'text/calendar;charset=utf-8');
  notify(t('notice.icsReady', { count: activities.length }), 'success');
}
</script>

<template>
  <div class="calendar-page">
    <div class="toolbar">
      <div class="period-nav">
        <button type="button" class="icon-button" :aria-label="t('calendar.previous')" @click="move(-1)"><ChevronLeft :size="20" aria-hidden="true" /></button>
        <h1 class="period-title" aria-live="polite">{{ heading }}</h1>
        <button type="button" class="icon-button" :aria-label="t('calendar.next')" @click="move(1)"><ChevronRight :size="20" aria-hidden="true" /></button>
        <button type="button" class="button button-small" @click="goToday">{{ t('calendar.today') }}</button>
      </div>
      <div class="view-tabs" role="tablist" :aria-label="t('calendar.views')">
        <button
          v-for="(v, i) in VIEWS"
          :id="`view-${v}`"
          :key="v"
          type="button"
          role="tab"
          class="view-tab"
          :aria-selected="view === v ? 'true' : 'false'"
          aria-controls="calendar-view"
          :tabindex="view === v ? 0 : -1"
          @click="view = v"
          @keydown="onViewKey($event, i)"
        >
          {{ t(`view.${v}`) }}
        </button>
      </div>
      <div class="toolbar-actions">
        <button type="button" class="button" :disabled="exporting" @click="exportPdf"><FileDown :size="16" aria-hidden="true" />{{ t('export.pdf') }}</button>
        <button type="button" class="button" @click="exportIcs"><CalendarArrowDown :size="16" aria-hidden="true" />{{ t('export.ics') }}</button>
        <button v-if="canEdit()" type="button" class="button button-primary" @click="create()"><CalendarPlus :size="16" aria-hidden="true" />{{ t('activity.new') }}</button>
      </div>
    </div>

    <FilterBar :filter="filter" :categories="state.categories" :persons="state.persons" @update="filter = $event">
      <template v-if="layer.state.available">
        <label class="inline-field layer-toggle">
          <input type="checkbox" role="switch" :checked="layer.state.on" @change="layer.toggle($event.target.checked)" />
          <span>{{ t('layer.toggle') }}</span>
          <!-- Room is kept for the spinner, so nothing moves while the layer loads. -->
          <LoaderCircle :size="14" class="layer-spinner" :class="{ on: layer.state.loading }" aria-hidden="true" />
        </label>
        <span class="visually-hidden" role="status">{{ layer.state.loading ? t('layer.loading') : '' }}</span>
      </template>
    </FilterBar>

    <div class="calendar-layout">
      <section id="calendar-view" class="calendar-main" role="tabpanel" :aria-labelledby="`view-${view}`">
        <p class="progress-line">
          <span>{{ t('calendar.progress', { done: stats.done, total: stats.total }) }}</span>
          <span class="progress-bar" aria-hidden="true"><span class="progress-fill" :style="{ width: stats.total ? `${(stats.done / stats.total) * 100}%` : '0%' }"></span></span>
        </p>
        <div v-if="layer.state.on" class="layer-notes" aria-live="polite">
          <p v-if="layer.state.signIn" class="layer-note">
            {{ t('layer.signIn') }} <a :href="signInUrl()">{{ t('layer.signInLink') }}</a>
          </p>
          <p v-if="layer.state.unavailable.length" class="layer-note">{{ t('layer.unavailable', { apps: layer.state.unavailable.join(', ') }) }}</p>
          <p v-if="layer.state.failed" class="layer-note">{{ t('layer.failed') }}</p>
        </div>
        <div v-if="state.activities.length === 0" class="empty-state">
          <h2>{{ t('calendar.emptyTitle') }}</h2>
          <p v-if="!canEdit()">{{ t('calendar.emptyViewer') }}</p>
          <p v-else>{{ t('calendar.emptyText') }}</p>
          <p v-if="canEdit()" class="empty-actions">
            <a class="button button-primary" href="#/templates">{{ t('calendar.useTemplate') }}</a>
            <button type="button" class="button" @click="create()">{{ t('activity.new') }}</button>
          </p>
        </div>
        <template v-if="state.activities.length > 0 || layerItems.length > 0">
          <PlanningWheel
            v-if="view === 'wheel'"
            :year="year"
            :occurrences="list"
            :categories="visibleCategories"
            :today="today"
            :person-name="personName"
            :layer="layerItems"
            @open="open"
            @month="showMonth"
            @quarter="showQuarter"
            @layer="layerDialog = $event"
          />
          <PeriodList
            v-else-if="view === 'year' || view === 'quarter'"
            :year="year"
            :month-list="view === 'year' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : quarterMonths"
            :occurrences="list"
            :categories="state.categories"
            :person-name="personName"
            :today="today"
            :compact="view === 'year'"
            :layer="layerItems"
            @open="open"
            @toggle="toggle"
            @month="showMonth"
            @layer="layerDialog = $event"
          />
          <MonthView
            v-else
            :year="year"
            :month="month"
            :occurrences="list"
            :categories="state.categories"
            :today="today"
            :can-create="canEdit()"
            :layer="layerItems"
            @open="open"
            @create="create"
            @layer="layerDialog = $event"
          />
          <ul v-if="view === 'wheel'" class="legend" :aria-label="t('calendar.legend')">
            <li v-for="c in visibleCategories" :key="c.id"><span class="dot" :style="{ background: c.color }" aria-hidden="true"></span>{{ c.name }}</li>
            <li class="legend-shape"><span class="shape-circle" aria-hidden="true"></span>{{ t('export.activity') }}</li>
            <li class="legend-shape"><span class="shape-diamond" aria-hidden="true"></span>{{ t('activity.deadline') }}</li>
            <li class="legend-shape"><span class="shape-done" aria-hidden="true"></span>{{ t('status.done') }}</li>
            <li v-if="layerItems.length" class="legend-shape"><span class="shape-layer" aria-hidden="true"></span>{{ t('layer.legend') }}</li>
          </ul>
        </template>
      </section>
      <UpcomingPanel
        :overdue="attention.overdue"
        :soon="attention.soon"
        :days="state.settings.upcomingDays"
        :categories="state.categories"
        :person-name="personName"
        :today="today"
        @open="open"
        @toggle="toggle"
      />
    </div>

    <ActivityDialog
      v-if="dialog"
      :key="dialog.activity.id"
      :activity="dialog.activity"
      :occurrence-date="dialog.occurrenceDate"
      :is-new="dialog.isNew"
      :readonly="!canEdit()"
      :categories="state.categories"
      :persons="state.persons"
      :tasks="dialogTasks"
      :can-send-task="tasksAvailable()"
      @save="save"
      @delete="remove"
      @toggle="toggleInDialog"
      @task-sent="taskSent"
      @close="dialog = null"
    />
    <SuiteItemDialog v-if="layerDialog" :items="layerDialog" @close="layerDialog = null" />
  </div>
</template>
