export const posts = [
  {
    id: '1',
    title: 'Test Post 1',
    slug: 'test-post-1',
    content: 'This is content of Test Post 1',
  },
  {
    id: '2',
    title: 'Test Post 2',
    slug: 'test-post-2',
    content: 'This is content of Test Post 2',
  },
  {
    id: '3',
    title: 'Test Post 3',
    slug: 'test-post-3',
    content: 'This is content of Test Post 3',
  },
];

export const users = [
  {
    id: '1',
    name: 'User 1',
    postsIds: ['1', '2'],
  },
  {
    id: '2',
    name: 'User 2',
    postsIds: ['3'],
  },
];

export const getUsers = () => {
  return users;
};

export const getPosts = () => {
  return posts;
};

export const getUserById = (id) => {
  return users.find((user) => user.id === id);
};

export const getPostById = (id) => {
  return posts.find((post) => post.id === id);
};

export const getUserWithPost = (userId, postId) => {
  const user = getUserById(userId);

  if (!user) return null;
  if (!user.postsIds.includes(postId)) return null;

  const post = getPostById(postId);

  if (!post) return null;

  return post;
};

export const getUserPosts = (userId) => {
  const user = getUserById(userId);
  const post = getPosts().filter((post) => user.postsIds.some((p) => post.id.includes(p)));

  return post;
};
