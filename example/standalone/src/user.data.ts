export type User = {
  id: string;
  name: string;
  email: string;
};

export const users = new Map<User['id'], User>([
  [
    '1',
    {
      id: '1',
      name: 'User 1',
      email: 'user1@email.com',
    },
  ],
  [
    '2',
    {
      id: '2',
      name: 'User 2',
      email: 'user2@email.com',
    },
  ],
  [
    '3',
    {
      id: '3',
      name: 'User 3',
      email: 'user2@email.com',
    },
  ],
]);
