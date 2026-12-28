'use client';
import './next.css';
import styles from './next.module.css';

export const Styled = () => <><p id="shared">shared</p><p id="styled" className={styles.styled}>styled</p></>;
