import type { Metadata } from 'next';
import { AccountDeletionPage } from '@/components/account-deletion-page';

export const metadata: Metadata = {
  title: 'حذف حساب LiveStar | Account deletion',
  description: 'Request deletion of your LiveStar account and review which identity fields are removed and which records remain.',
};

export default function Page() { return <AccountDeletionPage />; }
