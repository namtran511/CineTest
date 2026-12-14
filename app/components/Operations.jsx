"use client";
import {useEffect,useState} from "react";
import {Banknote,Armchair,TicketCheck,RotateCw} from "lucide-react";
import "./operations.css";

const money=n=>Number(n).toLocaleString("vi-VN")+"đ";
const when=s=>new Date(s).toLocaleString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"});
export async function operation(payload){
    const response=await fetch("/api/staff/operations",payload?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}:{cache:"no-store"});
    const result=await response.json();
    if(!response.ok) throw new Error(result.error);
    return result;
}
export default function Operations({admin,data,onChanged,resume}){
    const [info,setInfo]=useState(null),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
    const [roomId,setRoom]=useState(data.rooms[0]?.id||""),[scope,setScope]=useState("seat"),[count,setCount]=useState("");
    const [receipt,setReceipt]=useState("");
    const room=id=>data.rooms.find(r=>r.id===id);
    useEffect(()=>{let live=true;operation().then(x=>{if(live)setInfo(x)}).catch(e=>{if(live)setMessage(e.message)});return()=>{live=false}},[data]);
    async function run(payload,form){
        if(busy)return;
        setBusy(true);setMessage("");
        try{
            if(payload)await operation(payload);
            if(payload?.action==="close")setCount("");
            if(payload?.action==="receipt")setReceipt("");
            form?.reset();
            setInfo(await operation());
            if(payload){setMessage("Đã ghi nhận thay đổi.");await onChanged()}
        }catch(e){setMessage(e.message)}
        finally{setBusy(false)}
    }
    function submit(payload){
        return e=>{e.preventDefault();const form=e.currentTarget;void run({...Object.fromEntries(new FormData(form)),...payload},form)}
    }
    const cash=info?.cash;
    return <div className="ops">
      <div className="ops-line"><span role="status">{message || "Dữ liệu theo giờ Việt Nam"}</span><button className="mg-secondary" disabled={busy} onClick={()=>run()}><RotateCw size={15}/> Cập nhật</button></div>
      {info && <>
        {info.interrupted.map(s=><div key={s.id} className="mg-alert ops-line"><span>{s.title} · {s.name} · {when(s.start_time)} · Còn {s.remaining} đơn trên suất đã đóng</span><button className="mg-secondary" onClick={()=>resume({id:s.id,startTime:s.start_time})}>Tiếp tục hủy</button></div>)}
        <div className="ops-grid">
          <section className="mg-card"><h2><Banknote/> Chốt ca của tôi</h2>
            <p>Quỹ dự kiến gồm đầu ca, bán tiền mặt và thu bổ sung, trừ hoàn tiền, chi và nộp bớt. Không tính chuyển khoản.</p>
            <div className="ops-balance"><small>{cash.orders} đơn tiền mặt</small><strong>{money(cash.expected)}</strong></div>
            <form onSubmit={submit({action:"close",...cash,counted:Number(count)})}>
              <label>Số tiền thực đếm (đ)<input type="number" min="0" required placeholder="0" value={count} onChange={e=>setCount(e.target.value)}/></label>
              {count!==""&&<span>Chênh lệch <b>{money(Number(count)-cash.expected)}</b></span>}
              <label>Ghi chú bàn giao<input name="reason" maxLength={300} placeholder="Giải thích nếu có chênh lệch" required={Number(count)!==cash.expected}/></label>
              <button className="mg-primary" disabled={(!cash.orders&&!cash.moves)||busy}>Xác nhận chốt ca</button>
            </form>
          </section>
          <section className="mg-card"><h2><Armchair/> Bảo trì phòng và ghế</h2>
            <p>Chỉ khóa khi không còn vé hiệu lực hoặc lượt giữ bị ảnh hưởng. Mở lại sau khi sửa xong.</p>
            {admin&&data.rooms.length>0&&<form onSubmit={submit({action:"block",roomId,...(scope==="room"?{seat:"*"}:{})})}>
              <label>Phòng chiếu<select value={roomId} onChange={e=>setRoom(e.target.value)}>{data.rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
              <div className="ops-row"><label>Phạm vi<select value={scope} onChange={e=>setScope(e.target.value)}><option value="seat">Một ghế</option><option value="room">Cả phòng</option></select></label>
              {scope==="seat"&&<label>Mã ghế<input name="seat" maxLength={3} pattern="[a-zA-Z][1-9][0-9]?" placeholder="A5" required/></label>}</div>
              <label>Lý do<input name="reason" minLength={3} maxLength={300} required placeholder="Ví dụ, ghế hỏng tựa lưng"/></label>
              <button className="mg-primary" disabled={busy}>Tạm ngừng bán</button>
            </form>}
            {!info.blocks.length&&<p>Không có khu vực đang khóa.</p>}
            {info.blocks.map(b=><div className="ops-item ops-line" key={b.id}><span>{room(b.room_id)?.name} · {b.seat==="*"?"Cả phòng":b.seat}<small>{b.reason}</small></span>{admin&&<button className="mg-secondary" disabled={busy} onClick={()=>run({action:"unblock",id:b.id})}>Mở lại</button>}</div>)}
          </section>
        </div>
        <section className="mg-card"><h2><TicketCheck/> Bồi hoàn tại quầy · {info.claims.length}</h2><p>Đối chiếu mã đơn gốc. Chỉ ghi nhận sau khi đã giao vé thay thế cho khách vãng lai. Mỗi ghế được nhận một vé.</p>
          {!info.claims.length&&<strong>Không có đơn chờ bàn giao.</strong>}
          {info.claims.map(c=><div className="ops-item" key={c.id}><div className="ops-line"><span><b>{c.code}</b> · {data.movies.find(m=>m.id===c.movie_id)?.title} · {JSON.parse(c.seats).length} vé</span><button className="mg-secondary" onClick={()=>setReceipt(receipt===c.id?"":c.id)}>Đối chiếu</button></div>
          {receipt===c.id&&<form onSubmit={submit({action:"receipt",id:c.id})}><label>Mã biên nhận và vé thay thế<input required minLength={5} maxLength={300} name="reason"/></label><button disabled={busy} className="mg-primary">Xác nhận đã giao đủ vé</button></form>}</div>)}
        </section>
        <section className="mg-card"><h2>Lịch sử chốt ca gần đây</h2>{!info.shifts.length&&<p>Chưa có ca đã chốt.</p>}{info.shifts.map(c=><div className="ops-line ops-item" key={c.id}><span>{c.name} · {when(c.closed_at)}<small>{c.orders} đơn · {c.note}</small></span><span>Thực thu {money(c.counted)}<small>Chênh lệch {money(c.counted-c.expected)}</small></span></div>)}</section>
      </>}
    </div>
}
