import { useState } from "react";
import { House, Plus, LogOut } from "lucide-react";
import type { Api } from "./api";
import { Brand, Field, Result, useAction } from "./ui";

type SetupProps = { api: Api; refresh: () => void };

export function CreatePersonalSpace({api,refresh}: SetupProps) {
  const [name,setName]=useState("Bếp cá nhân");
  const a=useAction();
  return <form className="stack" onSubmit={e=>{
    e.preventDefault();
    void a.run(async()=>{
      await api("/spaces",{method:"POST",body:{kind:"personal",name}});
      refresh();
    },"Đã tạo một không gian riêng. Chọn kho mới từ menu.");
  }}>
    <h3>Tạo không gian riêng</h3>
    <p className="muted">Bạn chỉ được sở hữu một không gian hoạt động tại một thời điểm.</p>
    <Field label="Tên không gian">
      <input required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/>
    </Field>
    <button className="btn primary" disabled={a.busy || !name.trim()}><Plus size={18}/> Tạo không gian</button>
    <Result error={a.error} success={a.success}/>
  </form>;
}

export function EmptySpaceState({api,refresh,logout}: SetupProps & {logout:()=>void}) {
  const [token,setToken]=useState("");
  const a=useAction();
  return <div className="full-center">
    <Brand/>
    <section className="card stack" style={{width:"100%",maxWidth:460}}>
      <House size={32}/>
      <h1>Chưa có không gian hoạt động</h1>
      <p>Hãy tạo một bếp riêng mới hoặc tham gia không gian gia đình bằng mã mời.</p>
      <CreatePersonalSpace api={api} refresh={refresh}/>
      <form className="stack" onSubmit={e=>{
        e.preventDefault();
        void a.run(async()=>{
          await api("/invitations/accept",{method:"POST",body:{token:token.trim()}});
          setToken("");
          refresh();
        },"Đã tham gia gia đình.");
      }}>
        <h3>Tham gia bằng mã mời</h3>
        <Field label="Mã mời">
          <input required value={token} onChange={e=>setToken(e.target.value)} placeholder="Mã do chủ hộ gửi"/>
        </Field>
        <button className="btn secondary" disabled={a.busy || !token.trim()}>Tham gia</button>
        <Result error={a.error} success={a.success}/>
      </form>
      <button className="btn secondary" onClick={logout}><LogOut size={18}/> Đăng xuất</button>
    </section>
  </div>;
}
