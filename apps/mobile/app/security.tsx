import React from 'react';
import { RoleGuard } from '../src/components/ui';
import { SecurityPanel } from '../src/components/SecurityPanel';

export default function SecurityScreen() {
  return (
    <RoleGuard allowedRoles={['STUDENT', 'TEACHER', 'ADMIN']}>
      <SecurityPanel />
    </RoleGuard>
  );
}
