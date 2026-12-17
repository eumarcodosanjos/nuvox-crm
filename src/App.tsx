import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { LoginCRM } from "@/components/layout/LoginCRM";
import Dashboard from "@/pages/Dashboard";

const EmBreve = lazy(() => import("@/pages/EmBreve"));
const ReunioesKime = lazy(() => import("@/pages/ReunioesKime"));
const Pipeline = lazy(() => import("@/pages/Pipeline"));
const Leads = lazy(() => import("@/pages/Leads"));
const Conversas = lazy(() => import("@/pages/Conversas"));
const Campanhas = lazy(() => import("@/pages/Campanhas"));
const Tarefas = lazy(() => import("@/pages/Tarefas"));
const Contratos = lazy(() => import("@/pages/Contratos"));
const Propostas = lazy(() => import("@/pages/Propostas"));
const Prospeccao = lazy(() => import("@/pages/Prospeccao"));
const Parcelas = lazy(() => import("@/pages/Parcelas"));
const Custos = lazy(() => import("@/pages/Custos"));

const EM_BREVE = ["clientes", "relatorios"];

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<LoginCRM><AppLayout /></LoginCRM>}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route
            path="/leads"
            element={
              <Suspense fallback={null}>
                <Leads />
              </Suspense>
            }
          />
          <Route
            path="/pipeline"
            element={
              <Suspense fallback={null}>
                <Pipeline />
              </Suspense>
            }
          />
          {["/conversas", "/conversas/:telefone"].map((rota) => (
            <Route
              key={rota}
              path={rota}
              element={
                <Suspense fallback={null}>
                  <Conversas />
                </Suspense>
              }
            />
          ))}
          {["/campanhas", "/campanhas/:id"].map((rota) => (
            <Route
              key={rota}
              path={rota}
              element={
                <Suspense fallback={null}>
                  <Campanhas />
                </Suspense>
              }
            />
          ))}
          <Route path="/propostas" element={<Suspense fallback={null}><Propostas /></Suspense>} />
          {["/contratos", "/contratos/:id"].map((rota) => (
            <Route
              key={rota}
              path={rota}
              element={
                <Suspense fallback={null}>
                  <Contratos />
                </Suspense>
              }
            />
          ))}
          <Route path="/tarefas" element={<Suspense fallback={null}><Tarefas /></Suspense>} />
          <Route path="/parcelas" element={<Suspense fallback={null}><Parcelas /></Suspense>} />
          <Route path="/custos" element={<Suspense fallback={null}><Custos /></Suspense>} />
          <Route path="/prospeccao" element={<Suspense fallback={null}><Prospeccao /></Suspense>} />
          <Route path="/reunioes/:id" element={<Suspense fallback={null}><ReunioesKime /></Suspense>} />
          {EM_BREVE.map((rota) => (
            <Route
              key={rota}
              path={`/${rota}/*`}
              element={
                <Suspense fallback={null}>
                  <EmBreve />
                </Suspense>
              }
            />
          ))}
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
