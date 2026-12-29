/** YYYY-MM-DD in London. */
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' });
export const london = (t) => day.format(t);
const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
export const clock = (t) => hm.format(t);
/** Hour of the day in London, 0 to 23. */
export const hour = (t) => Number(clock(t).slice(0, 2));
