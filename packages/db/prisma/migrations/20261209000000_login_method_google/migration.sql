-- Sign-in with a Google ID token is recorded in the login activity as its own method.
ALTER TYPE "LoginMethod" ADD VALUE IF NOT EXISTS 'GOOGLE';
