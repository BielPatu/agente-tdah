import { LegalDocument } from '@/components/legal-document';
import { TERMS_OF_USE } from '@/lib/legal';

export default function TermsScreen() {
  return <LegalDocument intro="Regras para usar o Atente." sections={TERMS_OF_USE} />;
}
