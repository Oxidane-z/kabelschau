/** The passing message at the edge of the page. Its place is always there: a screen reader says what is written into
 *  one, and often misses one that comes onto the page with its words. */
export const Toast = ({ children }: { children: string }) => <div className={children ? 'toast' : 'unseen'} role="status">{children}</div>
