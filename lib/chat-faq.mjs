import { TEAM_INFO } from './team-info.mjs';

// Keep this limited to published information. Never send a question to another service.
export function faqReply(question) {
  const { basics, sponsors, achievements, faq } = TEAM_INFO;
  const normalize = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/[!?.]+$/, '');
  const text = normalize(question);
  const exact = faq.find(item => normalize(item.q) === text);
  if (exact) return exact.a;
  const ro = /\b(salut|buna|cum|unde|cand|care|cine|sunt|este|aveti|echipa|sponsori|inscriere|premii|intalniri|recrutari)\b/.test(text);
  const email = basics.contactEmail;
  const topics = ro
    ? 'Pot răspunde la întrebări despre echipă, înscriere, întâlniri, sponsori și premii.'
    : 'I can answer questions about the team, joining, meetings, sponsors and awards.';

  if (/^(hi+|hu|hey|hello|salut|buna( ziua)?|help)( peppers)?$/.test(text)) {
    return (ro ? 'Salut! ' : 'Hi! ') + topics;
  }
  if (/\b(join|apply|recruit\w*|inscri\w*|recrut\w*|alatur\w*)\b/.test(text)) {
    return ro ? 'Recrutăm doar la școală. Detaliile se anunță la Liceul Teoretic de Informatică „Grigore Moisil” din Iași.' : basics.howToJoin;
  }
  if (/\b(meet|meetings?|intalni\w*|sedint\w*)\b/.test(text)) {
    return ro ? 'Ne întâlnim marțea la ora 20:00, la școală și online.' : `${basics.meetingDaysTimes}. ${basics.meetingLocation}.`;
  }
  if (/\b(sponsors|partners|sponsori|sponsorii|parteneri\w*)\b/.test(text) && sponsors.length) {
    return (ro ? 'Partenerii noștri includ ' : 'Our partners include ') + sponsors.map(s => s.name).join(', ') + '.';
  }
  if (/\b(sponsor\w*|support|donat\w*|mentor\w*|ajut\w*|sustin\w*)\b/.test(text)) {
    return ro ? `Scrie-ne la ${email} pentru sponsorizări, donații sau mentorat.` : basics.fundraisingInfo;
  }
  if (/\b(socials?|instagram|facebook|youtube)\b/.test(text)) return basics.socials;
  if (/\b(contact|e-?mail|mail)\b/.test(text)) return email;
  if (/\b(awards?|prizes?|premi\w*)\b/.test(text) && achievements.length) {
    return achievements.slice(0, 5).map(a => [a.season, a.title].filter(Boolean).join(' — ')).join('\n');
  }
  if (/\b(rookie|founded|infiint\w*)\b/.test(text)) return 'FTC rookie year — ' + basics.rookieYear;
  if (/\b(team number|who are you|who (is|are) peppers|about (the team|peppers)|where are you|based|location|school|echipa|scoala|liceu\w*|numarul echipei)\b/.test(text)) {
    return `${basics.name}\n${basics.school}\n${basics.location}`;
  }
  return ro ? `Nu am această informație în FAQ. ${topics} Pentru alte întrebări, scrie la ${email}.`
    : `I couldn’t find that in our FAQ. ${topics} For other questions, email ${email}.`;
}
