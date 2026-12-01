'use client';

import { useRouter } from 'next/navigation';

export type ScopeOption = { value: string; label: string; href: string };

export function WorkspaceScope({
  label,
  value,
  options,
  placeholder,
}: {
  label: string;
  value: string;
  options: ScopeOption[];
  placeholder?: string;
}) {
  const router = useRouter();
  return (
    <select
      key={value}
      aria-label={label}
      defaultValue={options.some((option) => option.value === value) ? value : ''}
      onChange={(event) => {
        const option = options.find((item) => item.value === event.target.value);
        if (option) router.push(option.href);
      }}
    >
      {placeholder && (
        <option value="" disabled>
          {placeholder}
        </option>
      )}
      {options.map((item) => (
        <option key={item.value} value={item.value}>
          {item.label}
        </option>
      ))}
    </select>
  );
}
