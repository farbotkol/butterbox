import test from 'node:test';
import assert from 'node:assert/strict';
import { queueIssue, dependenciesComplete, checkState, checksRequired, independentReview,
  blockingReview, freshWork, writerState, repairDecision, scopeConflict, effectivePaths, markReady, advanceBatch, reviewThreadDecision, resolveVerifiedThread, verificationDecision,
  ciDecision, trustedPolicyChecks, verifyTrustedPolicies, missingWorkflowRuns, deliveryWaitDecision, writerActivity, createPeerInventory, unifiedCI, clearedCIWaits, confirmAllGates, protectedTransition, mergeReviewEligible, collectWriterActivity } from '../tools/delivery-controller/native-delivery.mjs';

const head = 'a'.repeat(40), other = 'b'.repeat(40);
const repoUrl = 'https://api.github.com/repos/farbotkol/butterbox';
const issue = overrides => ({
  number: 349, state: 'open', user: { id: 11307166 },
  title: '[BB-UI-04] Roster controls', body: 'Parent: #345. Approved story',
  labels: [{ name: 'autonomy-ready' }, { name: 'P0.04' }], assignees: [], ...overrides,
});
const check = overrides => ({ name: 'verify', head_sha: head, id: 1,
  app: { slug: 'github-actions', id:15368 }, status: 'completed', conclusion: 'success', ...overrides });
const snapshot = (...runs) => ({ total_count: runs.length, check_runs: runs });
const pr = { user: { id: 11307166 }, head: { sha: head } };
const review = overrides => ({ id: 1, user: { id: 175728472, login: 'copilot-pull-request-reviewer[bot]' },
  state: 'COMMENTED', commit_id: head, ...overrides });

test('only owner-authorized UX wave stories qualify for the native queue', () => {
  assert.equal(queueIssue(issue()), true);
  for (const change of [
    { state: 'closed' }, { user: { id: 1 } }, { pull_request: {} },
    { title: '[BB-UI-04] Unapproved', body: 'Parent: #999.' },
    { labels: [{ name: 'P0.04' }] },
    { labels: [{ name: 'autonomy-ready' }, { name: 'P0.04' }, { name: 'hold' }] },
    { labels: [{ name: 'autonomy-ready' }, { name: 'P0.04' }, { name: 'P0.05' }] },
  ]) assert.equal(Boolean(queueIssue(issue(change))), false);
});

test('native dependency closure, not a controller audit marker, determines readiness', () => {
  const done = { repository_url: repoUrl, state: 'closed', state_reason: 'completed' };
  assert.equal(dependenciesComplete([]), true);
  assert.equal(dependenciesComplete([done]), true);
  assert.equal(dependenciesComplete([{ ...done, state: 'open' }]), false);
  assert.equal(dependenciesComplete([{ ...done, state_reason: 'not_planned' }]), false);
  assert.equal(dependenciesComplete([{ ...done, repository_url: repoUrl + '-other' }]), false);
});

test('required CI is successful only on the current head and trusted integration', () => {
  assert.equal(checkState(snapshot(check({ head_sha: other })), 'verify', head), 'missing');
  assert.equal(checkState(snapshot(check({ app: { slug: 'other-app' } })), 'verify', head), 'missing');
  assert.equal(checkState(snapshot(check({ app: { slug: 'github-actions', id:99 } })), 'verify', head), 'missing');
  assert.equal(checkState(snapshot(check(), check({ id: 2, conclusion: 'failure' })), 'verify', head), 'failure');
  assert.equal(checkState(snapshot(check()), 'verify', head), 'success');
  assert.throws(() => checkState({ total_count: 2, check_runs: [check()] }, 'verify', head));
  assert.deepEqual(checksRequired,['verify','database','database-smoke','product-criteria','targeted']);
  assert.deepEqual(trustedPolicyChecks,['guard','check']);
});

test('native review is independent, exact-head and cannot be the implementing agent', () => {
  assert.equal(independentReview([review()], pr), true);
  assert.equal(independentReview([review({ commit_id: other })], pr), false);
  assert.equal(independentReview([review({ user: pr.user, author_association: 'OWNER' })], pr), false);
  assert.equal(independentReview([review({ user: { id: 198982749 }, author_association: 'COLLABORATOR' })], pr), false);
  assert.equal(independentReview([review({ state: 'DISMISSED' })], pr), false);
  assert.equal(blockingReview([review({ state: 'CHANGES_REQUESTED' })]), true);
  assert.equal(blockingReview([review({ state: 'CHANGES_REQUESTED' }), review({ id: 2, state: 'COMMENTED' })]), true);
  assert.equal(blockingReview([review({ state: 'CHANGES_REQUESTED' }), review({ id: 2, state: 'APPROVED' })]), false);
});

test('an old assigned task remains assigned without blocking new unrelated work', () => {
  const now = Date.parse('2026-12-02T04:00:00Z');
  const assigned = { assignees: [{ id: 198982749 }] };
  const recent = issue({ ...assigned, updated_at: '2026-12-02T03:50:00Z' });
  const stale = issue({ ...assigned, number: 350, updated_at: '2026-12-02T01:00:00Z' });
  assert.equal(freshWork([recent, stale], new Map(), now), 1);
  const linked=new Map([[350,[{number:387,updated_at:'2026-12-02T03:59:00Z'}]]]);
  assert.equal(freshWork([recent,stale],linked,now,new Map([[387,{last:now-120*60000}]])),1);
  assert.equal(freshWork([recent,stale],linked,now,new Map([[387,{active:true,last:0}]])),2);
  assert.equal(freshWork([stale], new Map(), now), 0);
});

const branchPR={number:385,head:{ref:'copilot/roster',sha:head}};
const run=(overrides={})=>({id:1,event:'dynamic',name:'Running Copilot cloud agent',head_branch:branchPR.head.ref,
  head_repository:{full_name:'farbotkol/butterbox'},actor:{id:198982749},status:'completed',conclusion:'success',
  head_sha:other,created_at:'2026-12-02T01:00:00Z',updated_at:'2026-12-02T01:10:00Z',...overrides});
test('historical native writer evidence survives a subsequent head; live or missing writers block',()=>{
  assert.equal(writerState([run()],branchPR),'stopped');
  assert.equal(writerState([run(),run({id:2,status:'in_progress'})],branchPR),'active');
  assert.equal(writerState([],branchPR),'unknown');
  assert.equal(writerState([run({head_branch:'copilot/unrelated'})],branchPR),'unknown');
});
test('overlapping roster scope is serialized; independent navigation scope may proceed',()=>{
  assert.equal(scopeConflict(['src/app/roster'],['src/app/roster/page.tsx']),true);
  assert.equal(scopeConflict(['src/app/roster','docs/USER_GUIDE.md'],['src/components/app-shell.tsx','docs/USER_GUIDE.md']),false);
  assert.equal(scopeConflict([],['src/app/roster']),true);
});
test('native repair waits for activity, counts actual runs and limits attempts and elapsed time',()=>{
  const now=Date.parse('2026-12-02T04:00:00Z'),limits={attempts:5,idle:3600000,window:21600000};
  const native=run({name:'Agent Merge on PR #385'});
  const request={user:{id:11307166},body:'<!-- butterbox-recovery:ci:'+head+':123 -->',created_at:'2026-12-02T02:00:00Z'};
  const args={now,limits,head,comments:[],runs:[native]};
  assert.equal(repairDecision(args),'request');
  assert.equal(repairDecision({...args,runs:[run({status:'in_progress'})]}),'waiting');
  assert.equal(repairDecision({...args,comments:[request]}),'unconfirmed');
  assert.equal(repairDecision({...args,comments:[request],now:Date.parse('2026-12-02T02:10:00Z')}),'waiting');
  assert.equal(repairDecision({...args,comments:[request],runs:[native,run({id:2,created_at:'2026-12-02T02:01:00Z',updated_at:'2026-12-02T03:30:00Z'})]}),'waiting');
  assert.equal(repairDecision({...args,runs:Array.from({length:5},(_,id)=>({...native,id}))}),'exhausted');
  assert.equal(repairDecision({...args,now:Date.parse('2026-12-02T08:00:00Z')}),'exhausted');
});

test('actual roster diff does not block implemented navigation merely because of broad scope hints',()=>{
  const roster=effectivePaths(['src/components','src/app/globals.css','src/app/roster'],
    ['src/components/roster-quick-changes.tsx','src/app/roster/page.tsx','tests/e2e/auth.spec.mjs']);
  const navigation=effectivePaths(['src/components/app-shell.tsx','src/app/globals.css'],
    ['src/components/app-shell.tsx','src/app/globals.css','tests/e2e/auth.spec.mjs']);
  assert.equal(scopeConflict(roster,navigation),false);
  assert.equal(scopeConflict(roster,effectivePaths(['src/app/roster','src/components'],[])),true);
  assert.equal(scopeConflict(roster,['src/components/roster-quick-changes.tsx']),true);
});
test('live comment-triggered native run blocks another writer and counts completed repair',()=>{
  const comment=run({id:2,name:'Addressing comment on PR #385',status:'in_progress'});
  assert.equal(writerState([run(),comment],branchPR),'active');
  const now=Date.parse('2026-12-02T04:00:00Z'),limits={attempts:5,idle:3600000,window:21600000};
  const request={user:{id:11307166},body:'@copilot repair',created_at:'2026-12-02T02:00:00Z'};
  const completed={...comment,status:'completed',created_at:'2026-12-02T02:01:00Z',updated_at:'2026-12-02T02:15:00Z'};
  assert.equal(repairDecision({runs:[run(),completed],comments:[request],now,limits,head}),'request');
});
test('native ready transition requires confirmed GraphQL response and exact head',async()=>{
  const candidate={...branchPR,node_id:'PR_node',state:'open',draft:true};
  const result={data:{markPullRequestReadyForReview:{pullRequest:{isDraft:false}}}};
  await markReady(candidate,async id=>{assert.equal(id,'PR_node');return result;},async()=>({...candidate,draft:false}));
  await assert.rejects(markReady(candidate,async()=>({errors:[{type:'FORBIDDEN'}]}),async()=>candidate),/FORBIDDEN/);
  await assert.rejects(markReady(candidate,async()=>result,async()=>({...candidate,draft:false,head:{sha:other}})),/expected head/);
});
test('one failing operation does not block the other stream, but the overall run fails',async()=>{
  const seen=[];
  await assert.rejects(advanceBatch([{pr:{number:385}},{pr:{number:388}}],async({pr})=>{
    seen.push(pr.number); if(pr.number===385) throw new Error('FORBIDDEN');return true;
  }),/PR #385: FORBIDDEN/);
  assert.deepEqual(seen,[385,388]);
  assert.equal(await advanceBatch([{pr:{number:385}}],async()=>false),false);
});

const reviewPR={...pr,number:385};
const reviewURL='https://github.com/farbotkol/butterbox/pull/385#discussion_r4769210710';
const thread=(overrides={})=>({id:'PRRT_1',isResolved:false,isOutdated:true,comments:{totalCount:1,nodes:[{
  id:'PRRC_1',url:reviewURL,body:'Restore mobile focus to its opener',createdAt:'2026-12-02T12:03:47Z',
  isCopilotCodeReview:true,author:{login:'copilot-pull-request-reviewer'},originalCommit:{oid:other}
}]},...overrides});
const item='- [Restore mobile focus]('+reviewURL+')';
const section=(heading,content)=>'<details open>\n<summary><strong>'+heading+'</strong></summary>\n\n'+content+'\n</details>';
const approvedBody='<!-- ccr-overview-v2 -->\n\n### 🟢 Approval recommended\n\nThere are no active review issues for the contextual roster shift actions.\n\n';
const currentReview=(body,overrides={})=>review({id:10,body,submitted_at:'2026-12-02T14:35:15Z',...overrides});
const verifiedReview=currentReview(approvedBody+section('1 resolved since last review',item));
test('PR 385 approval with stale open threads is uncertain, not a new repair or automatic resolution',()=>{
  const report=currentReview(approvedBody+section('2 open issues',item));
  assert.equal(reviewThreadDecision(thread(),[report],reviewPR),'uncertain');
  assert.equal(reviewThreadDecision(thread(),[currentReview(approvedBody) ],reviewPR),'uncertain');
  assert.equal(reviewThreadDecision(thread(),[verifiedReview],reviewPR),'verified');
  assert.equal(reviewThreadDecision(thread(),[currentReview(approvedBody+section('1 resolved since last review',item)+section('1 open issue',item))],reviewPR),'uncertain');
  assert.equal(reviewThreadDecision(thread(),[verifiedReview,currentReview(approvedBody,{id:11})],reviewPR),'uncertain');
  assert.equal(reviewThreadDecision(thread(),[currentReview(verifiedReview.body,{commit_id:other})],reviewPR),'uncertain');
  assert.equal(reviewThreadDecision(thread(),[currentReview(verifiedReview.body,{user:{id:123}})],reviewPR),'uncertain');
});
test('fresh findings remain actionable and human or incomplete evidence cannot resolve',()=>{
  const t=thread();const c=t.comments.nodes[0];
  assert.equal(reviewThreadDecision(thread({isOutdated:false,comments:{totalCount:1,nodes:[{...c,originalCommit:{oid:head}}]}}),
    [currentReview(section('1 open issue',item+' · New'),{submitted_at:c.createdAt})],reviewPR),'actionable');
  assert.equal(reviewThreadDecision(thread({comments:{totalCount:2,nodes:[c]}}),[verifiedReview],reviewPR),'uncertain');
  assert.equal(reviewThreadDecision(thread({comments:{totalCount:1,nodes:[{...c,author:{login:'human'}}]}}),[verifiedReview],reviewPR),'human');
  assert.equal(reviewThreadDecision(thread({comments:{totalCount:2,nodes:[c,{author:{login:'human'}}]}}),[verifiedReview],reviewPR),'human');
  assert.equal(reviewThreadDecision(thread({isResolved:true}),[verifiedReview],reviewPR),'resolved');
  assert.equal(reviewThreadDecision(thread(),[verifiedReview,review({id:11,state:'CHANGES_REQUESTED',user:{id:42}})],reviewPR),'uncertain');
});
test('verified reconciliation confirms mutation and readback and fails closed on changed eligibility',async()=>{
  let calls=0;
  const refresh=async()=>({eligible:true,threads:[thread()],reviews:[verifiedReview]});
  const mutate=async id=>{calls++;assert.equal(id,'PRRT_1');return {data:{resolveReviewThread:{thread:{id,isResolved:true}}}}};
  const read=async()=>({headRefOid:head,reviewThreads:{nodes:[thread({isResolved:true})]}});
  await resolveVerifiedThread(reviewPR,'PRRT_1',{refresh,mutate,read});
  assert.equal(calls,1);
  await assert.rejects(resolveVerifiedThread(reviewPR,'PRRT_1',{refresh:async()=>({...await refresh(),eligible:false}),mutate,read}),/evidence changed/);
  await assert.rejects(resolveVerifiedThread(reviewPR,'PRRT_1',{refresh:async()=>({...await refresh(),threads:[thread({isResolved:true})]}),mutate,read}),/evidence changed/);
  assert.equal(calls,1);
  await assert.rejects(resolveVerifiedThread(reviewPR,'PRRT_1',{refresh,mutate:async()=>({errors:[{type:'FORBIDDEN'}]}),read}),/not confirmed/);
  await assert.rejects(resolveVerifiedThread(reviewPR,'PRRT_1',{refresh,mutate,read:async()=>({...await read(),headRefOid:other})}),/readback not confirmed/);
});

test('verification attempts are bounded per exact head; legacy reservation counts and cooldown applies',()=>{
  const now=Date.parse('2026-12-03T00:00:00Z');
  const reservation=(minutes,overrides={})=>({user:{id:41898282},created_at:new Date(now-minutes*60000).toISOString(),
    body:'<!-- butterbox-review-verification:'+head+' -->\nIndependent re-review requested',...overrides});
  const decide=(comments,pending=false)=>verificationDecision({comments,head,now,pending});
  assert.deepEqual(decide([]),{state:'request',attempts:0});
  assert.deepEqual(decide([reservation(20)]),{state:'request',attempts:1});
  assert.deepEqual(decide([reservation(20),reservation(5)]),{state:'pending',attempts:2});
  assert.deepEqual(decide([reservation(40),reservation(20)]),{state:'request',attempts:2});
  assert.deepEqual(decide([reservation(40),reservation(20),reservation(5)]),{state:'pending',attempts:3});
  const exhausted=[reservation(60),reservation(40),reservation(20)];
  assert.deepEqual(decide(exhausted),{state:'exhausted',attempts:3});
  assert.deepEqual(decide([...exhausted,reservation(1,{body:'<!-- butterbox-review-verification-exhausted:'+head+' -->\n@farbotkol'})]),{state:'escalated',attempts:3});
  assert.deepEqual(decide(exhausted,true),{state:'pending',attempts:3});
  assert.deepEqual(decide([reservation(1,{user:{id:11307166}}),reservation(1,{body:'<!-- butterbox-review-verification:'+other+' -->\nIndependent review'}),reservation(1,{body:'<!-- butterbox-recovery:review:'+head+':123 -->\n@copilot repair'})]),{state:'request',attempts:0});
  assert.deepEqual(decide([reservation(20,{created_at:'invalid'})]),{state:'uncertain',attempts:1});
});
test('observed alternative approval wording still requires explicit individual resolution',()=>{
  const newer=approvedBody.replace('There are no active review issues','No active review issues were identified');
  assert.equal(reviewThreadDecision(thread(),[currentReview(newer+section('1 resolved since last review',item))],reviewPR),'verified');
  assert.equal(reviewThreadDecision(thread(),[currentReview(newer+section('1 open issue',item))],reviewPR),'uncertain');
});

test('CI missing and skipped never pass, real failures trigger repair, active CI waits',()=>{
  const rows=checksRequired.map((name,id)=>check({name,id:id+1}));
  const set=(name,fields)=>rows.map(c=>c.name===name?{...c,...fields}:c);
  const decide=(r,mergeable=true)=>ciDecision(snapshot(...r),head,mergeable);
  assert.equal(decide(rows).outcome,'passed');
  assert.equal(decide(rows,null).outcome,'mergeability');
  assert.equal(decide(rows,false).outcome,'repair');
  assert.deepEqual(decide(rows.slice(0,-1)).missing,['targeted']);
  assert.equal(decide(rows.slice(0,-1)).outcome,'blocked');
  assert.equal(decide(set('verify',{conclusion:'skipped'})).outcome,'blocked');
  assert.equal(decide(set('verify',{conclusion:null})).states.verify,'unknown');
  assert.equal(decide(set('verify',{conclusion:'failure'}).slice(0,-1)).outcome,'repair');
  assert.equal(decide(set('verify',{status:'in_progress'})).outcome,'waiting');
  assert.equal(decide(set('verify',{conclusion:'failure'}).map(c=>c.name==='targeted'?{...c,status:'queued'}:c)).outcome,'waiting');
});
const policyPR={number:387,state:'open',head:{sha:head,ref:'copilot/roster'},base:{sha:other,ref:'copilot/Development'}};
test('trusted base policy execution requires both policies and exact unchanged head/base',async()=>{
  const seen=[],deps={read:async()=>policyPR,checkout:async()=>other,tip:async()=>other,ancestry:async()=>true,run:async n=>seen.push(n)};
  await verifyTrustedPolicies(policyPR,deps);
  assert.deepEqual(seen,['guard','check']);
  seen.length=0;
  await assert.rejects(verifyTrustedPolicies(policyPR,{...deps,checkout:async()=>head}),/checkout/);
  assert.deepEqual(seen,[]);
  await assert.rejects(verifyTrustedPolicies(policyPR,{...deps,run:async n=>{seen.push(n);throw Error('policy failed');}}),/policy failed/);
  assert.deepEqual(seen,['guard']);
  seen.length=0;let reads=0;
  await assert.rejects(verifyTrustedPolicies(policyPR,{...deps,read:async()=>++reads===1?policyPR:{...policyPR,head:{...policyPR.head,sha:other}}}),/changed during/);
  assert.deepEqual(seen,['guard']);
});
test('missing CI recovery only chooses completed exact-head attributable PR workflow',()=>{
  const run=(fields={})=>({id:12,path:'.github/workflows/ci.yml',event:'pull_request',head_sha:head,head_branch:policyPR.head.ref,
    head_repository:{full_name:'farbotkol/butterbox'},status:'completed',conclusion:'failure',pull_requests:[{number:387,head:{sha:head},base:{sha:other}}],...fields});
  const decide=(...runs)=>missingWorkflowRuns({total_count:runs.length,workflow_runs:runs},policyPR,['verify','database']);
  assert.deepEqual(decide(run()),[{id:12,path:'.github/workflows/ci.yml'}]);
  assert.deepEqual(decide(run(),run({id:13,status:'in_progress'})),[]);
  assert.deepEqual(decide(run(),run({id:13,conclusion:'action_required'})),[]);
  assert.deepEqual(decide(run({id:12,head_sha:other}),run({id:13,event:'workflow_dispatch'}),run({id:14,head_branch:'copilot/other'}),run({id:15,pull_requests:[{number:393,head:{sha:head},base:{sha:other}}]})),[]);
  assert.throws(()=>decide(run(),run()),/Incomplete exact-head workflow inventory/);
});
test('durable exact-head waits reserve once and escalate without trusting owner or agent markers',()=>{
  const now=Date.parse('2026-12-03T01:00:00Z');
  const marker=(kind,phase,age,fields={})=>({user:{id:41898282},created_at:new Date(now-age*60000).toISOString(),
    body:'<!-- butterbox-delivery-wait:'+head+':'+kind+':'+phase+' -->\nrecord',...fields});
  const decide=(comments,kind='ci-missing')=>deliveryWaitDecision({comments,head,kind,now});
  const first=marker('ci-missing','observed',35);
  assert.equal(decide([]),'record');
  assert.equal(decide([marker('ci-missing','observed',20)]),'waiting');
  assert.equal(decide([first]),'recover');
  assert.equal(decide([first,marker('ci-missing','recovery-reserved',3)]),'waiting');
  assert.equal(decide([marker('ci-missing','observed',45)]),'recover');
  assert.equal(decide([marker('ci-missing','observed',60),marker('ci-missing','recovery-reserved',50)]),'escalate');
  assert.equal(decide([first,marker('ci-missing','escalated',20),marker('ci-missing','cleared',10)]),'record');
  assert.equal(decide([first,marker('ci-missing','cleared',10),marker('ci-missing','observed',5)]),'waiting');
  assert.equal(decide([marker('ci-missing','observed',100),marker('ci-missing','recovery-reserved',60),marker('ci-missing','cleared',50),marker('ci-missing','observed',40)]),'waiting');
  assert.equal(decide([first,marker('ci-missing','escalated',1)]),'escalated');
  assert.equal(decide([marker('ci-missing','observed',50,{user:{id:11307166}})]),'record');
  assert.equal(decide([marker('writer-unknown','observed',30)],'writer-unknown'),'escalate');
  assert.equal(decide([],'repair-exhausted'),'escalate');
});

test('stale reported base is accepted only on verified live Development ancestry',async()=>{
  const tip='c'.repeat(40),seen=[];
  const deps={read:async()=>policyPR,checkout:async()=>tip,tip:async()=>tip,
    ancestry:async(a,b)=>a===other&&b===tip,run:async n=>seen.push(n)};
  assert.equal(await verifyTrustedPolicies(policyPR,deps),tip);
  assert.deepEqual(seen,['guard','check']);
  await assert.rejects(verifyTrustedPolicies(policyPR,{...deps,ancestry:async()=>false}),/ancestor/);
  let reads=0;
  await assert.rejects(verifyTrustedPolicies(policyPR,{...deps,tip:async()=>++reads===1?tip:head}),/changed during/);
});
test('approval pending check never triggers coding repair',()=>{
  const rows=checksRequired.map(name=>check({name,conclusion:name==='verify'?'action_required':'success'}));
  assert.equal(ciDecision(snapshot(...rows),head,true).outcome,'approval');
});
test('controller comments are not writer activity',()=>{
  const old=run({updated_at:'2026-12-02T01:10:00Z'});
  const a=writerActivity(branchPR,[old],[{user:{id:41898282},body:'diagnostic',created_at:'2026-12-02T04:00:00Z'}]);
  assert.equal(a.last,Date.parse(old.updated_at));
  assert.equal(a.active,false);
  assert.equal(writerActivity(branchPR,[old],[{user:{id:11307166},body:'@copilot repair',created_at:'2026-12-02T04:00:00Z'}]).unconfirmed,true);
});
test('peer inventory reuses immutable file data and revalidates mutable metadata',async()=>{
  let rows=[{...policyPR,head:{...policyPR.head,repo:{full_name:'farbotkol/butterbox'}},draft:true,body:'initial'}];
  let reads=0;
  const inventory=createPeerInventory({list:async()=>rows,files:async()=>{reads++;return [{path:'src/a'}];}});
  await inventory();await inventory();
  assert.equal(reads,1);
  rows=[{...rows[0],body:'updated'}];
  assert.equal((await inventory())[0].body,'updated');
  assert.equal(reads,1);
  rows=[{...rows[0],head:{...rows[0].head,sha:other}}];
  await inventory();assert.equal(reads,2);
  let calls=0;
  const changing=createPeerInventory({list:async()=>++calls===1?rows:[{...rows[0],draft:false}],files:async()=>[]});
  await assert.rejects(changing(),/inventory changed/);
});

test('unified workflow inventory blocks repair before check creation and ignores obsolete approvals',()=>{
  const rows=checksRequired.map(name=>check({name,conclusion:name==='verify'?'failure':'success'}));
  const r=(id,path,fields={})=>({id,path,event:'pull_request',head_sha:head,head_branch:policyPR.head.ref,
    head_repository:{full_name:'farbotkol/butterbox'},status:'completed',conclusion:'success',
    pull_requests:[{number:387,head:{sha:head},base:{sha:other}}],...fields});
  const ci=(...workflow_runs)=>unifiedCI(snapshot(...rows),{total_count:workflow_runs.length,workflow_runs},{...policyPR,mergeable:true});
  const path='.github/workflows/ci.yml';
  assert.equal(ci(r(1,path,{conclusion:'action_required'}),r(2,path)).outcome,'repair');
  assert.equal(ci(r(3,path,{status:'queued',conclusion:null})).outcome,'waiting');
  assert.equal(ci(r(3,path,{conclusion:'action_required',pull_requests:[]})).outcome,'approval');
  const approval=ci(r(3,path,{conclusion:'action_required'}));
  assert.equal(clearedCIWaits(approval).includes('workflow-approval'),false);
  assert.deepEqual(clearedCIWaits(ci(r(3,path,{status:'queued'}))),[]);
});
test('actual protected transition gate blocks every mutation on policy rejection or drift',async()=>{
  const candidate={...policyPR,mergeable:true,draft:true};
  const deps={fresh:async()=>candidate,ci:async()=>({outcome:'passed'}),tip:async()=>other,
    ancestry:async()=>true,checkout:async()=>other,run:async()=>{},passed:async()=>{},blocked:async()=>{}};
  for(const action of ['ready','review','reconciliation','merge']) {
    let mutations=0;
    const transition=d=>protectedTransition(candidate,action,{gates:p=>confirmAllGates(p,d),mutate:async()=>{mutations++;return true;}});
    for(const policy of trustedPolicyChecks) assert.equal(await transition({...deps,run:async n=>{if(n===policy)throw Error('policy denied');}}),false);
    let calls=0;
    assert.equal(await transition({...deps,tip:async()=>++calls===1?other:head}),false);
    calls=0;
    assert.equal(await transition({...deps,fresh:async()=>++calls<3?candidate:{...candidate,head:{...candidate.head,sha:other}}}),false);
    assert.equal(mutations,0);
    assert.equal(await transition(deps),true);
    assert.equal(mutations,1);
  }
});
test('final merge review gate rejects new thread, changed reference or review after policy execution',async()=>{
  const candidate={...policyPR,user:{id:11307166}},story={number:350};
  const meta={closingIssuesReferences:{nodes:[{number:350,repository:{nameWithOwner:'farbotkol/butterbox'}}]},
    reviewThreads:{nodes:[]},reviewDecision:'APPROVED'};
  let merged=0;
  for(const changed of [{...meta,reviewThreads:{nodes:[{isResolved:false}]}},{...meta,closingIssuesReferences:{nodes:[]}},{...meta,reviewDecision:'CHANGES_REQUESTED'}]) {
    assert.equal(await protectedTransition(candidate,'merge',{gates:async()=>candidate,
      validate:()=>mergeReviewEligible(candidate,story,[review()],changed),mutate:async()=>++merged}),false);
  }
  assert.equal(merged,0);
  assert.equal(mergeReviewEligible(candidate,story,[review()],meta),true);
});
test('uncertain writer reservations expire and capacity inventory failures remain isolated',async()=>{
  const now=Date.parse('2026-12-02T04:00:00Z'),assigned=issue({assignees:[{id:198982749}],updated_at:new Date(now).toISOString()});
  const old={...branchPR,created_at:'2026-12-02T01:00:00Z'};
  const otherIssue={...assigned,number:350};
  const linked=new Map([[assigned.number,[old]],[350,[{...old,number:388}]],[999,[{...old,number:999}]]]);
  const called=[];
  const activity=await collectWriterActivity([assigned,otherIssue],linked,{runs:async p=>{called.push(p.number);if(p.number===385)throw Error('inventory');return [];},comments:async()=>[],report:()=>{}});
  assert.deepEqual(called,[385,388]);
  assert.equal(freshWork([assigned,otherIssue],linked,now,activity),0);
  activity.set(385,{active:true,last:0});
  assert.equal(freshWork([assigned,otherIssue],linked,now,activity),1);
});
