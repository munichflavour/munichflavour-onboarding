'use strict';
// „Neu in der App“: kurze Hinweise für Mitarbeiter auf der Startseite. Jede Änderung an der Mitarbeiteransicht
// bekommt hier einen Eintrag; den Text vorher dem Inhaber zeigen. ids fortlaufend und nie wiederverwenden:
// users.news_seen_id merkt sich die größte weggetippte id. Ein Eintrag gilt nur für Personen, die an seinem
// Tag (date) schon angelegt waren; neuere sehen ihn nur im Verlauf.
const NEUIGKEITEN = [
  { id: 1, date: '2026-12-15', title: 'Als Nächstes',
    text: 'Dein nächstes Event steht oben in Gold, mit Zeit, Ort, Team und Route.' },
  { id: 2, date: '2026-12-16', title: 'Meine Unterlagen', link: '/unterlagen.html',
    text: 'Deine Angaben, dein Lohn und deine Dokumente an einem Ort. Hygienebelehrung und Co. lädst du selbst mit dem Handy hoch.' },
  { id: 3, date: '2026-12-16', title: 'Abschlussliste nach jedem Event',
    text: 'Nach dem Event füllt einer aus dem Team die Abschlussliste aus: Arbeitszeiten, verbrauchte Getränke und Besonderheiten. Sie steht unter Zu erledigen, am Eventtag schon vor dem Ende. Wer sie zuerst abschickt, erledigt sie für alle.' },
  { id: 4, date: '2026-12-17', title: 'Deine Events: zwei Wochen im Blick',
    text: 'Unter Deine Events siehst du jetzt alle Events der nächsten zwei Wochen, mit deiner Funktion und dem Hinweis aus der Planung.' },
];

const newestFirst = list => [...list].sort((a, b) => b.id - a.id);
const maxId = (entries = NEUIGKEITEN) => entries.reduce((m, e) => Math.max(m, e.id), 0);

// Ungesehen: id größer als die gemerkte und am Tag des Eintrags schon angelegt.
function unseenFor(user, entries = NEUIGKEITEN) {
  const seen = Number(user && user.news_seen_id) || 0;
  const since = String((user && user.created_at) || '').slice(0, 10);
  return newestFirst(entries.filter(e => e.id > seen && (!since || e.date >= since)));
}

module.exports = { NEUIGKEITEN, unseenFor, maxId, newestFirst };
