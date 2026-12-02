"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  getAppNavGroups,
  isNavActive,
  isNavSectionActive,
} from "./AppNavigation";
import styles from "./AppHeader.module.css";

function initials(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "HR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function roleLabel(isHr: boolean, canApprove: boolean) {
  if (isHr) return "Кадровая служба";
  if (canApprove) return "Руководитель подразделения";
  return "Сотрудник";
}

export function AppHeader({
  fullName,
  isHr,
  canApprove,
}: {
  fullName: string;
  isHr: boolean;
  canApprove: boolean;
}) {
  const pathname = usePathname();
  const groups = getAppNavGroups(isHr, canApprove);
  const activeGroup =
    groups.find((group) => isNavSectionActive(pathname, group)) ?? null;
  const fanChildren = activeGroup?.children ?? [];

  return (
    <header className={styles.header}>
      <div className={styles.bar}>
        <Link className={styles.brand} href="/overtime">
          <Image
            className={styles.brandMark}
            src="/tfoms-yugra-logo.png"
            alt=""
            width={40}
            height={36}
            priority
          />
          <span>HR</span>
        </Link>
        <nav className={styles.nav} aria-label="Основная навигация">
          <div className={styles.deck}>
            {groups.map((group) => {
              const primaryActive = isNavActive(pathname, group.primary);
              const sectionActive = isNavSectionActive(pathname, group);
              return (
                <Link
                  key={group.id}
                  href={group.primary.href}
                  aria-current={primaryActive ? "page" : undefined}
                  className={styles.section}
                  data-active={sectionActive}
                >
                  {group.primary.label}
                </Link>
              );
            })}
          </div>
          {fanChildren.length > 0 ? (
            <div className={styles.fan}>
              {fanChildren.map((child) => {
                const active = isNavActive(pathname, child);
                return (
                  <Link
                    key={child.href}
                    href={child.href}
                    aria-current={active ? "page" : undefined}
                    className={styles.child}
                  >
                    {child.label}
                  </Link>
                );
              })}
            </div>
          ) : null}
        </nav>
        <div className={styles.user}>
          <span className={styles.avatar} aria-hidden="true">
            {initials(fullName)}
          </span>
          <span className={styles.userMeta}>
            <strong>{fullName}</strong>
            <span>{roleLabel(isHr, canApprove)}</span>
          </span>
          <form action="/api/auth/logout" method="post">
            <button className={styles.logout} type="submit">
              Выйти
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
