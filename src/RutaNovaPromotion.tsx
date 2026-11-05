import { Link } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { useLoad } from './components';
export default function RutaNovaPromotion() {
  const { data } = useLoad<{ whatsappUrl: string | null }>('/api/platform/contact');
  return (
    <aside className="rutanova-promotion" aria-label="Conoce RutaNova">
      <strong>Potenciado por RutaNova</strong>
      <p>
        ¿Tienes un negocio y también quieres organizar tus envíos? Descubre cómo RutaNova puede
        ayudarte.
      </p>
      <div className="button-row">
        <Link className="button secondary small" to="/">
          Quiero conocer RutaNova
        </Link>
        {data?.whatsappUrl && (
          <a
            className="button secondary small"
            href={data.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={16} />
            Consultar por WhatsApp a RutaNova
          </a>
        )}
      </div>
    </aside>
  );
}
