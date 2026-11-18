import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import privacy from '../docs/legal/PRIVACY.md?raw';
import terms from '../docs/legal/TERMS.md?raw';
import dpa from '../docs/legal/DPA.md?raw';
import { Logo, Notice, Spinner, useLoad } from './components';
import type { LegalConfig } from './PrivacyPage';
export default function LegalPage({ publicMode = false }: { publicMode?: boolean } = {}) {
  const { document } = useParams();
  const productionBuild = import.meta.env.VITE_PRODUCTION_APP === 'true';
  const config = useLoad<LegalConfig>(publicMode ? null : '/api/legal/config');
  const source =
    document === 'privacidad'
      ? privacy
      : document === 'terminos'
        ? terms
        : document === 'tratamiento'
          ? dpa
          : null;
  if (
    !publicMode &&
    (productionBuild || config.loading || !config.data || config.data.production)
  ) {
    return (
      <main className="legal-page">
        <div className="legal-nav">
          <Logo />
          <Link to="/" className="back-link">
            <ArrowLeft size={16} />
            Volver al inicio
          </Link>
        </div>
        {config.loading ? (
          <Spinner />
        ) : config.error || !config.data ? (
          <Notice kind="error">
            No se pudo cargar la información legal aprobada. Intenta nuevamente antes de enviar
            datos personales.
          </Notice>
        ) : (
          <ProductionLegalDocument name={document} config={config.data} />
        )}
      </main>
    );
  }
  return (
    <main className="legal-page">
      <div className="legal-nav">
        <Logo />
        <Link to="/" className="back-link">
          <ArrowLeft size={16} />
          Volver al inicio
        </Link>
      </div>
      {source ? (
        <article>
          <span className="eyebrow orange-text">INFORMACIÓN LEGAL · MVP</span>
          <h1>{source.replace(/\r\n?/g, '\n').split('\n')[0].replace(/^# /, '')}</h1>
          <Notice>
            Documento pendiente de revisión legal. Los datos del operador y sus canales deben
            completarse antes del uso comercial.
          </Notice>
          {config.data && (
            <section className="legal-contact">
              <h2>Operador y canal de contacto</h2>
              {config.data.operator.name && <p>{config.data.operator.name}</p>}
              {config.data.operator.ruc && <p>RUC: {config.data.operator.ruc}</p>}
              {config.data.operator.address && <p>{config.data.operator.address}</p>}
              {config.data.operator.contactEmail && (
                <p>
                  <a className="text-link" href={'mailto:' + config.data.operator.contactEmail}>
                    {config.data.operator.contactEmail}
                  </a>
                </p>
              )}
              {config.data.operator.contactUrl && (
                <p>
                  <a
                    className="text-link"
                    href={config.data.operator.contactUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Canal de atención de datos personales
                  </a>
                </p>
              )}
              {!config.data.configured && (
                <Notice>
                  La información del operador todavía debe completarse antes del uso comercial.
                  Consulta al negocio desde su formulario para dirigir una solicitud.
                </Notice>
              )}
              <p>Versión del aviso: {config.data.consentVersion}</p>
            </section>
          )}
          {config.error && (
            <Notice kind="error">No se pudo cargar el canal del operador: {config.error}</Notice>
          )}
          <div className="legal-text">
            {source
              .replace(/\r\n?/g, '\n')
              .split('\n\n')
              .slice(1)
              .map((p, i) =>
                p.length < 100 && !p.includes('BORRADOR') ? (
                  <h2 key={i}>{p.trim()}</h2>
                ) : (
                  <p key={i}>{p.trim()}</p>
                ),
              )}
          </div>
        </article>
      ) : (
        <Notice kind="error">Documento no disponible.</Notice>
      )}
    </main>
  );
}

function ProductionLegalDocument({ name, config }: { name?: string; config: LegalConfig }) {
  const version = config.legalVersion || config.consentVersion;
  const approved =
    config.production === true &&
    config.configured &&
    config.operator.name?.trim() &&
    config.operator.address?.trim() &&
    config.operator.contactEmail?.trim() &&
    version?.trim() &&
    !/draft|borrador|pendiente/i.test(version) &&
    ['resend', 'brevo'].includes(config.emailProvider || '');
  if (!approved)
    return (
      <Notice>
        La información legal para la beta todavía no está habilitada. No se reciben datos personales
        hasta completar su revisión.
      </Notice>
    );
  const titles: Record<string, string> = {
    privacidad: 'Aviso de privacidad de RutaNova',
    terminos: 'Condiciones de la beta gratuita',
    tratamiento: 'Tratamiento de datos por cuenta del negocio',
  };
  const title = titles[name || ''];
  if (!title) return <Notice kind="error">Documento no disponible.</Notice>;
  const emailProvider = config.emailProvider === 'brevo' ? 'Brevo' : 'Resend';
  return (
    <article>
      <span className="eyebrow orange-text">RUTANOVA · BETA GRATUITA CONTROLADA</span>
      <h1>{title}</h1>
      <section className="legal-contact">
        <h2>Operador y canal de atención</h2>
        <p>{config.operator.name}</p>
        {config.operator.ruc && <p>RUC: {config.operator.ruc}</p>}
        <p>{config.operator.address}</p>
        <p>
          <a className="text-link" href={'mailto:' + config.operator.contactEmail}>
            {config.operator.contactEmail}
          </a>
        </p>
        {config.operator.contactUrl?.startsWith('https://') && (
          <p>
            <a
              className="text-link"
              href={config.operator.contactUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Canal de atención de datos personales
            </a>
          </p>
        )}
        <p>Versión: {version}</p>
      </section>
      <div className="legal-text">
        {name === 'privacidad' && (
          <>
            <h2>Datos y finalidades</h2>
            <p>
              RutaNova permite al negocio organizar solicitudes de envío. Para la cuenta se tratan
              el nombre, correo, teléfono, credenciales protegidas y datos de sesión. Para cada
              solicitud se reciben los datos del destinatario, modalidad, destino y fecha; dirección
              para delivery y documento únicamente cuando la modalidad lo requiere. El RUC del
              negocio es opcional.
            </p>
            <p>
              Estos datos se utilizan para gestionar la cuenta, verificar el correo, proteger el
              acceso y coordinar el pedido con el negocio. Registrar una solicitud no autoriza
              publicidad ni crea una guía de transporte. No incluyas datos sensibles o información
              ajena a la coordinación.
            </p>
            <h2>Responsables y proveedores</h2>
            <p>
              El negocio atiende las solicitudes relativas a sus destinatarios y define el
              tratamiento de sus pedidos. El operador gestiona las cuentas y presta la plataforma.
              El alojamiento, la base de datos y la protección Turnstile utilizan Cloudflare; el
              correo transaccional utiliza {emailProvider}. Para consultar el alcance de los
              servicios, proveedores y transferencias aplicables, contacta al operador.
            </p>
            <h2>Acceso, conservación y derechos</h2>
            <p>
              El acceso se limita según empresa, rol y permisos. El plazo técnico de conservación
              configurado por el negocio no se presenta como un plazo legal universal. Durante la
              beta el mantenimiento permanece en simulación y no realiza borrado automático; el
              cierre del piloto no elimina los registros por sí solo. Las copias de respaldo y las
              exportaciones requieren su propio procedimiento de conservación.
            </p>
            <p>
              Puedes solicitar información, acceso, rectificación, supresión u oposición por el
              canal del negocio o del operador que corresponda. Antes de entregar o modificar datos
              se verifica la identidad de forma proporcional. No envíes contraseñas, códigos de
              seguridad ni documentos completos en la consulta inicial. La atención se realiza
              conforme al procedimiento aprobado y los plazos aplicables.
            </p>
            <h2>WhatsApp y documentos</h2>
            <p>
              Si el negocio habilita WhatsApp, el formulario prepara un enlace después de guardar la
              solicitud. Tú decides abrirlo y enviar el mensaje. El resumen excluye el documento de
              identidad; abrir o cerrar WhatsApp no acredita envío, entrega o pago. Sus mensajes y
              copias están sujetos a las condiciones de WhatsApp y no se eliminan al borrar datos de
              RutaNova.
            </p>
          </>
        )}
        {name === 'terminos' && (
          <>
            <h2>Alcance de la beta</h2>
            <p>
              La beta es gratuita y de acceso controlado. Su vigencia y funciones se muestran en el
              panel del negocio; el operador puede habilitar, renovar o suspender el piloto según
              las condiciones acordadas. No se reciben pagos ni comprobantes durante esta etapa. Los
              precios de planes informados para el futuro no constituyen una obligación de pago del
              piloto.
            </p>
            <h2>Cuenta del negocio</h2>
            <p>
              Utiliza un correo propio verificable, protege tu contraseña y otorga a los
              colaboradores sólo los permisos necesarios. El negocio es responsable de la
              información que registra, de informar a los destinatarios y de utilizar el sistema
              conforme a las finalidades aprobadas. El RUC no es obligatorio para crear la cuenta.
            </p>
            <h2>Solicitudes y transportistas</h2>
            <p>
              RutaNova organiza solicitudes; no es una transportista, no crea guías oficiales ni
              confirma disponibilidad de una agencia. Las modalidades y agencias dependen de la
              configuración y del catálogo autorizado. Confirma las condiciones de despacho con el
              transportista. El negocio confirma directamente el costo de su delivery; el formulario
              no publica su tarifa interna.
            </p>
            <h2>Etiquetas, enlaces y continuidad</h2>
            <p>
              Las etiquetas PDF y QR son herramientas internas del negocio y no reemplazan
              documentos del transportista ni ofrecen seguimiento público. WhatsApp requiere el
              envío manual del usuario. El negocio debe revisar los pedidos y sus datos antes de
              despachar. Para asistencia o para revisar la vigencia del piloto, utiliza el canal del
              operador indicado arriba.
            </p>
            <p>
              La finalización o suspensión del piloto no confirma una eliminación de información.
              Consulta el procedimiento de acceso, conservación y cierre. Las condiciones de una
              futura contratación pagada se comunicarán por separado, antes de aceptarla.
            </p>
          </>
        )}
        {name === 'tratamiento' && (
          <>
            <h2>Instrucciones y acceso</h2>
            <p>
              El negocio determina la información de sus pedidos y las instrucciones de tratamiento
              que correspondan. RutaNova presta las funciones contratadas o habilitadas para el
              piloto y limita el acceso por empresa, roles y permisos. La administración técnica no
              autoriza usos ajenos a la prestación del servicio.
            </p>
            <h2>Datos y proveedores utilizados</h2>
            <p>
              Se tratan datos de cuentas, destinatarios y coordinación de envíos en la medida
              necesaria para esas funciones. La infraestructura utiliza Cloudflare y el correo de
              verificación, recuperación y seguridad utiliza {emailProvider}. La selección de una
              transportista no transmite automáticamente datos ni crea una guía. Las exportaciones y
              los mensajes enviados manualmente por el negocio requieren sus propios controles.
            </p>
            <h2>Conservación, solicitudes e incidentes</h2>
            <p>
              El negocio debe revisar los plazos y la información al destinatario según su
              operación. Las solicitudes de derechos requieren verificación de identidad y actuación
              autorizada; no se ejecuta una eliminación automática al recibirlas. El operador y el
              negocio coordinan la atención de incidencias, el cierre del servicio y el tratamiento
              de copias mediante los canales y procedimientos aprobados.
            </p>
            <p>
              Las responsabilidades, instrucciones, proveedores y transferencias aplicables deben
              constar en el acuerdo aprobado con el negocio. Este texto no sustituye las condiciones
              particulares que deban pactarse ni certifica por sí mismo el cumplimiento normativo.
            </p>
          </>
        )}
      </div>
    </article>
  );
}
