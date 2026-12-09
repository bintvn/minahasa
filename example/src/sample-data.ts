import { ForbiddenError, NotFoundError } from './errors.js';

export type Post = {
  id: string;
  title: string;
  slug: string;
  content: string | null;
  userId: string;
};

export type User = {
  id: string;
  name: string;
};

export type UserWithPosts = User & {
  posts: Post[];
};

export const posts: Post[] = [
  {
    id: '1',
    title: 'Test Post 1',
    slug: 'test-post-1',
    content: 'This is content of Test Post 1',
    userId: '1',
  },
  {
    id: '2',
    title: 'Test Post 2',
    slug: 'test-post-2',
    content: 'This is content of Test Post 2',
    userId: '1',
  },
  {
    id: '3',
    title: 'Test Post 3',
    slug: 'test-post-3',
    content: 'This is content of Test Post 3',
    userId: '2',
  },
];

export const users: User[] = [
  {
    id: '1',
    name: 'User 1',
  },
  {
    id: '2',
    name: 'User 2',
  },
];

export const getUsers = () => {
  return users;
};

export const getPosts = () => {
  return posts;
};

export const getUserById = (id: User['id']) => {
  const user = users.find((user) => user.id === id);

  if (!user) throw new NotFoundError(`User with ID ${id} is not found`);

  return user;
};

export const getPostById = (id: Post['id']) => {
  return posts.find((post) => post.id === id);
};

export const getPostsByUserId = (userId: User['id']) => {
  return posts.filter((post) => post.userId === userId);
};

export const getUserWithPost = (userId: User['id'], postId: Post['id']) => {
  const user = getUserById(userId);

  if (!user) throw new NotFoundError(`User with ID ${userId} is not found`);

  const post = getPostById(postId);

  if (!post) throw new NotFoundError(`Post with ID ${postId} is not found`);

  if (user.id !== post.userId)
    throw new ForbiddenError(
      `Access denied! Post with ID ${postId} is not owned by User with ID ${userId}`,
    );

  return post;
};

export const getUserPosts = (userId: User['id']) => {
  const user = getUserById(userId);

  if (!user) throw new NotFoundError(`User with ID ${userId} is not found!`);

  return getPostsByUserId(user.id);
};
