import { LegalDocument } from '@/components/legal-document';
import { PRIVACY_POLICY } from '@/lib/legal';

export default function PrivacyScreen() {
  return (
    <LegalDocument
      intro="Como o Atente trata seus dados pessoais, de acordo com a Lei Geral de Proteção de Dados (Lei 13.709/2018)."
      sections={PRIVACY_POLICY}
    />
  );
}
