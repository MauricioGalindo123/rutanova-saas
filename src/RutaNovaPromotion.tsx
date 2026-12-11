import { MessageCircle } from 'lucide-react';
import { useLoad } from './components';

export default function RutaNovaPromotion() {
  const { data } = useLoad<{ whatsappUrl: string | null }>('/api/platform/contact');
  return data?.whatsappUrl ? (
    <a
      className="button secondary small"
      href={data.whatsappUrl}
      target="_blank"
      rel="noopener noreferrer"
    >
      <MessageCircle size={16} aria-hidden="true" />
      Consultar por WhatsApp a RutaNova
    </a>
  ) : null;
}
