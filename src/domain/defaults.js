// Default categories, settings, the built-in annual planning templates and the sample data.

import { addDays, daysInMonth, toIso, today as todayIso } from './dates.js';
import { expand } from './recurrence.js';

export const LANGUAGES = ['fi', 'en'];
export const THEMES = ['system', 'light', 'dark'];

/** Example categories. Their ids are stable, so templates can refer to them. */
export const DEFAULT_CATEGORIES = [
  { id: 'finance', color: '#2563eb', name: { fi: 'Taloushallinto', en: 'Financial administration' } },
  { id: 'hr', color: '#c026d3', name: { fi: 'Henkilöstöhallinto', en: 'Human resources' } },
  { id: 'marketing', color: '#ea580c', name: { fi: 'Markkinointi', en: 'Marketing' } },
  { id: 'sales', color: '#16a34a', name: { fi: 'Myynti', en: 'Sales' } },
  { id: 'maintenance', color: '#64748b', name: { fi: 'Kunnossapito', en: 'Maintenance' } },
  { id: 'quality', color: '#0891b2', name: { fi: 'Laadunhallinta', en: 'Quality management' } },
  { id: 'development', color: '#7c3aed', name: { fi: 'Liiketoiminnan kehittäminen', en: 'Business development' } },
];

export function defaultCategory(id, language) {
  const c = DEFAULT_CATEGORIES.find((x) => x.id === id);
  return c ? { id: c.id, name: c.name[language], color: c.color } : null;
}

export function defaultCategories(language) {
  return DEFAULT_CATEGORIES.map((c) => defaultCategory(c.id, language));
}

export function defaultSettings(language) {
  return { language, theme: 'system', upcomingDays: 30 };
}

export function initialData(language) {
  return { settings: defaultSettings(language), categories: defaultCategories(language), persons: [], activities: [], templates: [] };
}

export function newId() {
  return crypto.randomUUID();
}

export function newActivity(values = {}) {
  const now = new Date().toISOString();
  return {
    id: newId(),
    title: '',
    description: '',
    categoryId: '',
    personId: '',
    date: todayIso(),
    recurrence: 'none',
    until: '',
    deadline: false,
    done: {},
    createdAt: now,
    updatedAt: now,
    ...values,
  };
}

// Built-in templates. Each item: [category, month, day, recurrence, deadline, Finnish title, English title].
const ANNUAL = [
  ['finance', 1, 12, 'monthly', true, 'Arvonlisäveroilmoitus ja maksu', 'VAT return and payment'],
  ['finance', 1, 12, 'monthly', true, 'Työnantajasuoritukset ja ennakonpidätykset', 'Employer contributions and withholding tax'],
  ['finance', 1, 5, 'monthly', false, 'Edellisen kuukauden kirjanpidon täsmäytys', 'Reconcile last month’s bookkeeping'],
  ['finance', 1, 20, 'yearly', false, 'Neljännesvuosikatsaus Q4', 'Quarterly review Q4'],
  ['finance', 4, 20, 'yearly', false, 'Neljännesvuosikatsaus Q1', 'Quarterly review Q1'],
  ['finance', 7, 20, 'yearly', false, 'Neljännesvuosikatsaus Q2', 'Quarterly review Q2'],
  ['finance', 10, 20, 'yearly', false, 'Neljännesvuosikatsaus Q3', 'Quarterly review Q3'],
  ['finance', 4, 30, 'yearly', true, 'Tilinpäätös ja veroilmoitus', 'Annual accounts and tax return'],
  ['finance', 6, 30, 'yearly', true, 'Varsinainen yhtiökokous', 'Annual general meeting'],
  ['finance', 11, 15, 'yearly', false, 'Seuraavan vuoden budjetti', 'Budget for next year'],
  ['hr', 1, 15, 'monthly', false, 'Palkanmaksu', 'Payroll'],
  ['hr', 2, 15, 'yearly', false, 'Kehityskeskustelut', 'Performance and development reviews'],
  ['hr', 3, 31, 'yearly', true, 'Kesälomat sovittu', 'Summer holidays agreed'],
  ['hr', 9, 15, 'yearly', false, 'Työterveys- ja työturvallisuuskatsaus', 'Occupational health and safety review'],
  ['hr', 12, 11, 'yearly', false, 'Pikkujoulut', 'Christmas party'],
  ['marketing', 1, 15, 'yearly', false, 'Vuoden markkinointisuunnitelma', 'Marketing plan for the year'],
  ['marketing', 1, 1, 'monthly', false, 'Uutiskirje asiakkaille', 'Customer newsletter'],
  ['marketing', 3, 2, 'yearly', false, 'Kevätkampanja alkaa', 'Spring campaign starts'],
  ['marketing', 8, 25, 'yearly', false, 'Verkkosivujen ja hakukoneoptimoinnin katsaus', 'Website and search review'],
  ['marketing', 11, 16, 'yearly', false, 'Joulukampanja alkaa', 'Christmas campaign starts'],
  ['sales', 1, 3, 'monthly', false, 'Myynnin kuukausikatsaus', 'Monthly sales review'],
  ['sales', 2, 3, 'yearly', false, 'Avainasiakastapaamiset', 'Key account meetings'],
  ['sales', 10, 1, 'yearly', false, 'Asiakastyytyväisyyskysely', 'Customer satisfaction survey'],
  ['sales', 12, 1, 'yearly', true, 'Hinnasto päivitetty seuraavalle vuodelle', 'Price list updated for next year'],
  ['maintenance', 1, 20, 'monthly', false, 'Varmuuskopioiden palautustesti', 'Backup restore test'],
  ['maintenance', 1, 10, 'yearly', false, 'Paloturvallisuus- ja ensiaputarkastus', 'Fire safety and first aid check'],
  ['maintenance', 4, 15, 'yearly', false, 'Kesärenkaat', 'Summer tyres'],
  ['maintenance', 6, 1, 'yearly', false, 'Laitteiden vuosihuolto', 'Annual equipment service'],
  ['maintenance', 10, 15, 'yearly', false, 'Talvirenkaat', 'Winter tyres'],
  ['maintenance', 11, 30, 'yearly', true, 'Ohjelmistolisenssien uusiminen', 'Software licence renewals'],
  ['quality', 3, 15, 'yearly', false, 'Toimittaja-arviointi', 'Supplier evaluation'],
  ['quality', 5, 12, 'yearly', false, 'Sisäinen auditointi', 'Internal audit'],
  ['quality', 6, 15, 'yearly', false, 'Asiakaspalautteiden analyysi', 'Customer feedback analysis'],
  ['quality', 8, 31, 'yearly', false, 'Tietosuojakatsaus', 'Data protection review'],
  ['quality', 12, 8, 'yearly', false, 'Johdon katselmus', 'Management review'],
  ['development', 1, 31, 'yearly', false, 'Koulutussuunnitelma', 'Training plan'],
  ['development', 8, 20, 'yearly', false, 'Strategiapäivä', 'Strategy day'],
  ['development', 10, 31, 'yearly', true, 'Investointipäätökset', 'Investment decisions'],
  ['development', 11, 2, 'yearly', false, 'Seuraavan vuoden vuosisuunnittelu', 'Planning for next year'],
];

const MONTHLY = ANNUAL.filter((i) => i[3] === 'monthly');

function items(list, language) {
  return list.map(([categoryId, month, day, recurrence, deadline, fi, en]) => ({
    title: language === 'fi' ? fi : en,
    description: '',
    categoryId,
    month,
    day,
    recurrence,
    deadline,
  }));
}

/** Built-in templates, in the given language. They cannot be changed, only applied or copied. */
export function builtInTemplates(language) {
  return [
    {
      id: 'builtin-annual',
      builtIn: true,
      name: language === 'fi' ? 'Pienyrityksen vuosikello' : 'Small business annual cycle',
      description:
        language === 'fi'
          ? 'Taloushallinnon määräpäivät, henkilöstöasiat, markkinointi, myynti, kunnossapito, laatu ja kehittäminen.'
          : 'Financial deadlines, people, marketing, sales, maintenance, quality and development through the year.',
      items: items(ANNUAL, language),
    },
    {
      id: 'builtin-monthly',
      builtIn: true,
      name: language === 'fi' ? 'Kuukausirutiinit' : 'Monthly routines',
      description: language === 'fi' ? 'Joka kuukausi toistuvat tehtävät.' : 'Tasks that repeat every month.',
      items: items(MONTHLY, language),
    },
  ];
}

/**
 * Activities from a template for a year. Categories the template refers to are created again from the defaults if
 * they were deleted; the returned categories list includes them.
 */
export function applyTemplate(template, year, categories, language, assign = () => '') {
  const result = [...categories];
  const activities = template.items.map((item) => {
    let categoryId = item.categoryId;
    if (!result.some((c) => c.id === categoryId)) {
      const restored = defaultCategory(categoryId, language);
      if (restored) result.push(restored);
      else categoryId = result[0]?.id ?? '';
    }
    const day = Math.min(item.day, daysInMonth(year, item.month));
    return newActivity({
      title: item.title,
      description: item.description,
      categoryId,
      personId: assign(categoryId),
      date: toIso(year, item.month, day),
      recurrence: item.recurrence,
      deadline: item.deadline,
    });
  });
  return { activities, categories: result };
}

/** Turns a year's activities into template items. */
export function templateFromActivities(name, description, activities) {
  return {
    id: newId(),
    builtIn: false,
    name,
    description,
    items: activities.map((a) => ({
      title: a.title,
      description: a.description,
      categoryId: a.categoryId,
      month: Number(a.date.slice(5, 7)),
      day: Number(a.date.slice(8, 10)),
      recurrence: a.recurrence,
      deadline: a.deadline,
    })),
  };
}

/** Invented people for the sample data. */
export const SAMPLE_PEOPLE = ['Aino Virtanen', 'Mikko Laine', 'Sanna Koski', 'Jari Niemi'];
const SAMPLE_OWNERS = { finance: 0, hr: 2, marketing: 1, sales: 1, maintenance: 3, quality: 2, development: 0 };

/**
 * Sample data: four people and the annual template for this year, with occurrences before today marked done,
 * except two that are left overdue.
 */
export function sampleData(language, now = new Date()) {
  const year = now.getFullYear();
  const persons = SAMPLE_PEOPLE.map((name) => ({ id: newId(), name }));
  const template = builtInTemplates(language)[0];
  const { activities, categories } = applyTemplate(template, year, defaultCategories(language), language, (categoryId) => persons[SAMPLE_OWNERS[categoryId] ?? 0].id);
  const today = todayIso(now);
  const past = expand(activities, `${year}-01-01`, addDays(today, -1));
  for (const { activity, date } of past.slice(0, Math.max(0, past.length - 2))) {
    activity.done = { ...activity.done, [date]: `${date}T12:00:00.000Z` };
  }
  return { persons, categories, activities };
}
