import bcrypt from 'bcryptjs';

const rounds = () => Number(process.env.BCRYPT_ROUNDS) || 12;

export const hashPassword = (plain) => bcrypt.hash(plain, rounds());
export const verifyPassword = (plain, hash) => bcrypt.compare(plain, hash);

// Compared against when the email is unknown, so login timing doesn't reveal which emails exist.
export const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
