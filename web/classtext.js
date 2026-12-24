"use strict";
/* A few plain sentences about each class and species, to help somebody choose. Written for Planet X in our
   own words; the rules text itself comes from the SRD (web/srd/heroes.json). */
const ABOUT_CLASS = {
  Barbarian: ["A fighter who runs on fury. When a barbarian rages, blows that would drop somebody else hardly slow them down, and their own land harder.", "Hits hard, shrugs off damage. The simplest class to play."],
  Bard: ["A performer whose music, words or jokes are real magic. Bards lift their friends, unsettle their enemies, and know a little about everything.", "Helps everyone, talks well, casts plenty of spells."],
  Cleric: ["Somebody a god has lent power to. Clerics heal, bless and protect, and some of them carry a heavy mace for everything else.", "The best healer, and sturdier than other casters."],
  Druid: ["A keeper of the wild places. Druids call on weather, plants and animals, and can take the shape of a beast.", "Nature magic and shapeshifting. Many choices each day."],
  Fighter: ["A master of weapons and armour, whether a knight, an archer or a tavern brawler. Fighters attack more often than anyone.", "Dependable in every fight. Easy to start, room to grow."],
  Monk: ["A martial artist who turns discipline into speed. Monks fight with their hands, run up walls and catch arrows out of the air.", "Fast and mobile, many small hits, no armour needed."],
  Paladin: ["A warrior held up by an oath. Paladins wear heavy armour, heal with a touch, and can pour holy light into a single strike.", "Tough, protective, with big hits when they count."],
  Ranger: ["A hunter and guide at home far from any road. Rangers track their quarry, fight well at range, and know a few useful spells.", "Bow or two blades, scouting and light magic."],
  Rogue: ["A thief, spy, charmer or treasure hunter. Rogues are good at more things than anyone and wait for the moment when one hit does it.", "Skills, stealth and one very big hit a turn."],
  Sorcerer: ["Somebody with magic in their blood. Sorcerers don't study: they bend their spells on the fly, making them quicker, quieter or stronger.", "Few spells, used very flexibly."],
  Warlock: ["Somebody who made a deal. A powerful being gave them magic, odd gifts, and maybe a debt.", "A few strong spells that come back after a short rest."],
  Wizard: ["A scholar of magic with a book full of spells. Wizards know more spells than anyone and pick the right ones each morning.", "The widest choice of spells, and the most fragile body."],
};
const ABOUT_SPECIES = {
  Dragonborn: "Proud folk with dragon ancestors. They breathe fire, frost, lightning, acid or poison, and later grow wings for a while.",
  Dwarf: "Stout and long-lived, at home in stone. Hard to poison and hard to knock down.",
  Elf: "Graceful, with centuries ahead of them. Elves don't sleep but rest in a trance, and each lineage knows a little magic.",
  Gnome: "Small, curious and quick-witted. Their minds are hard to fool with magic.",
  Goliath: "Tall mountain folk with a giant somewhere in the family, and one of that giant's gifts.",
  Halfling: "Small, cheerful and brave, with luck that turns their worst rolls around.",
  Human: "Found everywhere and good at anything. An extra skill, an extra feat, and inspiration every morning.",
  Orc: "Strong and tireless. When others fall, an orc gets back up.",
  Tiefling: "Touched by the lower planes, often with horns or a tail. They resist one kind of harm and know some dark magic.",
};
