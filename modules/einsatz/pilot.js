// Testpersonen für Einsätze in der App: Mitarbeiterkonten mit Freischaltung „einsatz“, nicht ausgeschieden.
function isPilot(db, userId) {
  return !!db.prepare(`SELECT 1 FROM users u JOIN user_programs p ON p.user_id = u.id AND p.program = 'einsatz'
    WHERE u.id = ? AND u.role = 'employee' AND u.left_at IS NULL`).get(userId);
}
const pilotUsers = db => db.prepare(`SELECT u.id, u.full_name name, u.rentman_crew_id crewId FROM users u
  JOIN user_programs p ON p.user_id = u.id AND p.program = 'einsatz' WHERE u.role = 'employee' AND u.left_at IS NULL ORDER BY u.id`).all();

module.exports = { isPilot, pilotUsers };
