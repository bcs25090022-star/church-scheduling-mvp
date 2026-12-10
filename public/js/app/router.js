import { renderAvailabilityScreen } from '../screens/absences.js';
import { renderCoordinatorsScreen } from '../screens/coordinators.js';
import { renderMembersScreen } from '../screens/members.js';
import { renderProfileScreen } from '../screens/profile.js';
import { renderRosterScreen } from '../screens/roster.js';

// Which screen draws each coordinator page (#roster, #members, ...).
// To add a screen: write screens/<name>.js with a render function, add one line here,
// and allow the name in getRouteFromHash (core/state.js).
export var SCREENS = {
  roster: renderRosterScreen,
  members: renderMembersScreen,
  availability: renderAvailabilityScreen,
  profile: renderProfileScreen,
  coordinators: renderCoordinatorsScreen
};

export function screenFor(route) {
  return SCREENS[route] || SCREENS.roster;
}
