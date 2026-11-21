import styles from "./post.module.css";

const NEEDS = /(\[NEEDS:[^\]]*\])/u;

export const placeholdersIn = (text: string) => text.match(/\[NEEDS:[^\]]*\]/gu) ?? [];

/** Post text with every [NEEDS: ...] placeholder highlighted. */
export function TextWithNeeds({ text, className }: { text: string; className?: string }) {
  return (
    <p className={className ?? styles.text}>
      {text.split(NEEDS).map((part, index) => index % 2 === 1 ? <mark key={index} className={styles.needs}>{part}</mark> : part)}
    </p>
  );
}
