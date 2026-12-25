// What each player can choose. Shared by the phone (buttons) and the big
// screen (models). The first item in each list is the default.
export const GEAR = {
  blade: {
    word: 'sword',
    items: [
      { id: 'ice', name: 'Ice', color: 0x6fe3ff },
      { id: 'lava', name: 'Lava', color: 0xff8a1f },
      { id: 'sun', name: 'Sun', color: 0xffe36b },
      { id: 'meteor', name: 'Meteor', color: 0xff6a3d },
      { id: 'space', name: 'Space', color: 0xa07bff },
      { id: 'blood', name: 'Blood', color: 0xff3355 },
      { id: 'thin', name: 'Gold', color: 0xffc94d },
    ],
  },
  range: {
    word: 'gun',
    items: [
      { id: 'starter', name: 'Starter', color: 0xfff3c4 },
      { id: 'water', name: 'Water', color: 0x55ccff },
    ],
  },
  rings: {
    word: 'plane',
    items: [
      { id: 'ww1', name: 'Scout', color: 0x8fb3cc },
      { id: 'cupido', name: 'Cupido', color: 0xff8f9f }, // licensed for non-commercial use only
      { id: 'rustborn', name: 'Rustborn', color: 0xe0c79a },
    ],
  },
};

export const pickGear = (game, id) => GEAR[game].items.find((g) => g.id === id) ?? GEAR[game].items[0];
