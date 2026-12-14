// TEMPORARY development switch: DEV_NO_AUTH=1 in .env.local skips login on this computer.
// The app then keeps data in this browser (like the original HTML app) because the database only
// serves signed-in users. Never active in a production build. Remove the line to turn login back on.
export const devNoAuth = () => process.env.NODE_ENV !== 'production' && process.env.DEV_NO_AUTH === '1';
export const DEV_MEMBER = 'dev-no-auth';
