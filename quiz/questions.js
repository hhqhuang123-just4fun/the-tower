// The question pool. Loaded by index.html before its own script.
const L=["Warm-up","One concept","Real situation","Mini codebase"];
const SHOP={cache:`<span class="file">cache.go</span>type entry struct { val string; exp time.Time }

type Cache struct {
	mu  sync.RWMutex
	m   map[string]entry
	ttl time.Duration   // 60 seconds
}

func (c *Cache) Get(k string) (string, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	e, ok := c.m[k]
	if !ok { return "", false }
	if time.Now().After(e.exp) {
		delete(c.m, k)
		return "", false
	}
	return e.val, true
}

func (c *Cache) Set(k, v string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.m[k] = entry{v, time.Now().Add(c.ttl)}
}`,
svc:`<span class="file">service.go</span>func (s *Service) Price(ctx context.Context, sku string) (string, error) {
	if v, ok := s.cache.Get(sku); ok {
		return v, nil
	}
	v, err := s.db.Load(ctx, sku)
	s.cache.Set(sku, v)
	return v, err
}`,
all:`<span class="file">service.go</span>func (s *Service) PriceAll(ctx context.Context, skus []string) map[string]string {
	out := map[string]string{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, sku := range skus {
		wg.Add(1)
		go func() {
			defer wg.Done()
			v, _ := s.Price(ctx, sku)
			mu.Lock()
			out[sku] = v
			mu.Unlock()
		}()
	}
	wg.Wait()
	return out
}`};
// l level, c code blocks, q question, o options (the right one first), at where the right one is shown, p plain words, w why
const Q=[
{id:"okfalse",k:"go",l:0,c:[`stock := map[string]int{"hat": 3, "mug": 0}
n, ok := stock["mug"]
fmt.Println(n, ok)`],q:"What does this print?",o:["0 true","0 false","nil true","It crashes, because the count is zero"],
p:["A <b>map</b> is a lookup table: name to number.","Reading one can give back two things: the value, and <code>ok</code>, which says whether the name was in the table."],
w:["Mug is in the table, with the value 0. So <code>ok</code> is true.","This matters because a missing name also gives 0. Only <code>ok</code> tells “we have none left” from “we never sold that”."]},
{id:"ignored",k:"fail",l:0,c:[`func save(name string) error { ... }

func main() {
	save("report")
	fmt.Println("saved")
}`],q:"The disk is full, so save returns an error. What does the user see?",o:["“saved”, although nothing was saved","The error text, and after that “saved” as well","The error text only","Nothing; the program stops at save"],
p:["<code>save</code> hands back an <b>error</b> value: empty when all went well, filled when it failed.","Go has no exceptions for this. Someone has to look at the value."],
w:["Nobody looks at the returned error, so the program carries on as if all is well.","An ignored error is one of the easiest things to spot in a review. Look for calls whose error is dropped, or assigned to <code>_</code>."]},
{id:"defer",k:"go",l:0,c:[`func steps() {
	fmt.Print("A ")
	defer fmt.Print("B ")
	fmt.Print("C ")
}`],q:"What does steps print?",o:["A C B","A B C","B A C","A C, and B is skipped"],
p:["<code>defer</code> means “do this when the function ends”."],
w:["B waits until the function is finished, so it comes last.","You will mostly see it for cleaning up: <code>defer mu.Unlock()</code> right after <code>mu.Lock()</code>, so the lock is always released."]},
{id:"alias",k:"go",l:1,c:[`a := []int{1, 2, 3, 4}
b := a[:2]
b = append(b, 99)
fmt.Println(a)`],q:"What does this print?",o:["[1 2 99 4]","[1 2 3 4]","[1 2 3 4 99]","[1 2 99]"],
p:["A <b>slice</b> is a window onto a list in memory.","<code>a[:2]</code> is a window on the first two items of <code>a</code>. <code>append</code> adds one item to the end of the window."],
w:["<code>b</code> is not a copy. It looks at the same memory as <code>a</code>, and there was room after its second item, so the 99 lands on top of the 3.","If you need a separate list, use <code>slices.Clone(a[:2])</code>."]},
{id:"mapcrash",k:"conc",l:1,c:[`hits := map[string]int{}   // shared

func handle(page string) {  // many run at the same time
	hits[page]++
}`],q:"This web server gets busy. What is the worst that can happen here?",o:["The whole server process dies","Some hits are not counted, nothing worse","Requests slow down while they wait for each other","One request fails and the others carry on"],
p:["<code>handle</code> runs once per request, and many requests run at the same moment.","All of them change the same lookup table, with nothing to take turns."],
w:["Go stops the program with “fatal error: concurrent map writes”. It cannot be caught with <code>recover</code>, so one hot page takes every request down.","Lost counts happen as well, but they are the milder half. Fix: a <code>sync.Mutex</code> around the map."]},
{id:"leak",k:"conc",l:1,c:[`func fetch(ctx context.Context) (string, error) {
	ch := make(chan string)
	go func() { ch <- slowCall() }()
	select {
	case r := <-ch:
		return r, nil
	case <-ctx.Done():       // the caller ran out of time
		return "", ctx.Err()
	}
}`],q:"The caller often gives up before slowCall finishes. What goes wrong over a day?",o:["Memory grows: each time, one background task waits forever","Nothing goes wrong; the background task ends as soon as fetch returns","The late result is given to the next caller of fetch","slowCall is stopped halfway and leaves broken data"],
p:["<code>go func()</code> starts a task in the background (a goroutine).","<code>ch</code> is a <b>channel</b>, a hand-over point. A sender waits until someone takes the value.","<code>select</code> waits for whichever comes first: the result, or the caller giving up."],
w:["After a timeout nobody is left to take the value, so the background task waits at the hand-over point for good. I ran it 50 times: 50 tasks were left over.","Fix: <code>make(chan string, 1)</code>. With room for one value, the sender can drop it and leave. Then 0 were left over."]},
{id:"bucket",k:"scale",l:2,c:[`// a bucket gains "rate" tokens a second; each request costs one
func (b *Bucket) Allow(now time.Time) bool {
	gained := int(now.Sub(b.last).Seconds()) * b.rate
	b.tokens = min(b.max, b.tokens+gained)
	b.last = now
	if b.tokens == 0 { return false }
	b.tokens--
	return true
}`],q:"The limit is 5 a second, starting with 10 tokens. A customer sends just 2 requests a second. What do they see?",o:["The first 10 work, then every request is refused","All requests work, as they should","About every second request is refused, because the limit is halved","No limit at all: the bucket never gets empty"],
p:["<code>now.Sub(b.last)</code> is the time since the last request.","<code>int(...)</code> cuts off everything after the decimal point.","The bucket is topped up, then one token is taken."],
w:["Requests come 0.5 seconds apart. <code>int(0.5)</code> is 0, so nothing is gained, and <code>last</code> moves forward anyway. The half second is thrown away every time. In my run, 10 of 1,000 requests got through.","Fix: keep tokens as a decimal number, or only move <code>last</code> by the time you really paid out. A test with one-second gaps would never find this."]},
{id:"fivesrv",k:"scale",l:2,c:[],q:"Your limit is 100 requests a minute per user. Five servers each count in their own memory, so a user can reach 500. Which fix holds under load?",o:["In Redis, add one and read the new count in a single step, with an expiry","In Redis, read the count, compare it with 100, and if it is lower, write count + 1","Keep local counts, and allow 20 a minute on each server","Keep local counts, and share them between servers every 10 seconds"],
p:["<b>Redis</b> is a fast store that all five servers can reach.","The question is what happens when two requests from the same user arrive at the same moment."],
w:["With read, compare, write, two servers can both read 99 and both say yes. Doing it in one step (<code>INCR</code>) removes that gap.","20 per server only works if requests spread evenly. Sharing every 10 seconds lets a burst through first. Both can be fine if “roughly 100” is good enough, which is worth asking the interviewer."]},
{id:"newkey",k:"fail",l:2,c:[`for i := 0; i < 3; i++ {
	key := uuid.NewString()
	err := pay.Charge(ctx, key, card, amount)
	if err == nil { return nil }
	time.Sleep(time.Second)
}
return errors.New("payment failed")`],q:"An AI wrote this retry. The payment company promises: the same key is only charged once. What is wrong?",o:["A new key each time means a slow success can be charged up to 3 times","Three tries are too few, so customers are told it failed too early","Sleeping one second blocks all other customers from paying","The key should be the card number, so that each card can only be charged once"],
p:["It tries to charge the card up to three times, waiting one second between tries.","The <b>key</b> is a label that lets the payment company recognise a repeat."],
w:["A timeout does not mean the charge failed. It may have gone through with the answer lost on the way back. With a new key, the next try looks like a new payment.","Fix: make the key once, before the loop, and store it with the order. One line in the wrong place, and it looks right at a glance: exactly what a reviewer should catch."]},
{id:"quad",k:"perf",l:2,c:[`func unique(ids []int) []int {
	var out []int
	for _, id := range ids {
		if !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}`],q:"It works on the 200 test ids. In production there are 1,000,000, nearly all different. What do you change first?",o:["Remember seen ids in a map, so each check is one step","Reserve space for out in advance, so it stops growing","Split the list over 8 goroutines and join the results","Sort out after every append, so searching is easier"],
p:["It goes through the ids and keeps each one it has not kept before.","<code>slices.Contains</code> looks through the whole kept list, item by item."],
w:["Every new id is compared with all the ones before it, so the work grows with the square of the list: twice the ids, four times the time. I measured 53 ms for 20,000 and 213 ms for 40,000. With a map, 40,000 took 4 ms.","Reserving space and goroutines help by a fixed factor. They do not change how it grows."]},
{id:"rlock",k:"conc",l:3,c:[SHOP.cache],q:"This price cache works in every test. Under real traffic the server sometimes crashes. Where is the bug?",o:["Get deletes from the map while holding only the read lock","Set does not check whether the item is already there","Get returns inside the if, so in that case the lock is never released","Set works out the expiry time before the item is stored"],
p:["Prices are kept in a map with an expiry time.","<b>RWMutex</b> has two locks. <code>RLock</code> is for readers, and many may hold it together. <code>Lock</code> is for writers, and only one may hold it.","<code>Get</code> looks up a price, throws it away if it is too old, and otherwise returns it."],
w:["Deleting is writing. Several readers hold the read lock together, so when an item expires, two of them can change the map at once. When I ran 16 readers, it died with “concurrent map read and map write”.","Fix: in <code>Get</code>, just report it as missing and let <code>Set</code> overwrite it. Or take the full lock for the delete. The returns are fine, because <code>defer</code> releases the lock."]},
{id:"poison",k:"cache",l:3,c:[SHOP.svc],q:"The database was down for 2 seconds. For the next minute, some customers saw an empty price and no error. Why?",o:["The empty result of the failed load was put in the cache","The cache lost its items when the database went down","The error was returned, but the page took a minute to show it","The database kept sending empty prices after it came back"],
p:["Ask the cache first. If it has the price, done.","Otherwise load it from the database, store it in the cache, and return it along with any error."],
w:["When <code>Load</code> fails, <code>v</code> is empty, and it is stored anyway. For the next 60 seconds the cache answers with an empty price and no error.","Fix: <code>if err != nil { return \"\", err }</code> before <code>Set</code>. The question to ask of any cache is: what does it store when things go wrong?"]},
{id:"fanout",k:"perf",l:3,c:[SHOP.all],q:"Someone calls this with 50,000 items. The database allows 100 connections. What is the best first change?",o:["Allow only a few loads at a time, for example 50","Raise the database limit to 50,000 connections","Replace the mutex and map with a sync.Map","Remove the goroutines and load one item after another"],
p:["It starts one background task per item, all at the same time.","Each fetches a price and writes it into a shared result, taking turns with <code>mu</code>.","<code>wg.Wait()</code> waits until all have finished."],
w:["Nothing limits how many run at once. With 5,000 items, I saw 5,000 loads hit the database together. An <code>errgroup</code> with <code>SetLimit(50)</code> fixes it in two lines.","One by one is safe but slow: at 20 ms each, 50,000 items take about 17 minutes. The mutex is not the problem. Also worth saying aloud: <code>v, _ :=</code> hides every error."]},
{id:"stampede",k:"cache",l:3,c:[SHOP.svc],q:"One popular item expires, and 2,000 requests ask for it at that moment. All 2,000 go to the database. Which fix is best?",o:["Let the first request load it, while the others wait for that same result","Hold the cache’s write lock during the load, so that only one request at a time gets in","Make cached prices last 10 minutes instead of 1","Look in the cache a second time just before loading"],
p:["Same function as before: cache first, then database.","Think of 2,000 requests that all find the cache empty at the same time."],
w:["Go has a ready-made package for this, <code>singleflight</code>: one load per item, and everyone gets its answer. With 10 servers it is up to 10 loads, which is usually fine.","Holding the write lock also stops the rush, but then a slow load of one item blocks the prices of every other item. A longer time makes the rush rarer, not smaller, and prices older."]},
{id:"aitest",k:"review",l:3,c:[`<span class="file">cache_test.go, written by the AI</span>func TestExpiry(t *testing.T) {
	c := NewCache(50 * time.Millisecond)
	c.Set("a", "1")
	time.Sleep(60 * time.Millisecond)
	if _, ok := c.Get("a"); ok {
		t.Fatal("should have expired")
	}
}`,SHOP.cache],q:"The AI says: “The cache is correct, the expiry test passes.” What is the best next step?",o:["Ask for a test where many goroutines call Get on expired items, run with -race","Ask it to raise the sleep to 200 ms, so that the test is more reliable","Ask it to read its code again and confirm that there are no bugs","Accept it, since the test covers the lines that delete the item"],
p:["The test stores a price that lasts 50 ms, waits 60 ms, and checks that it is gone.","<code>-race</code> is a Go switch that reports when two tasks touch the same data without taking turns."],
w:["The test uses one task, and the bug needs two. I ran exactly this test with <code>-race</code>: it passes. With 16 tasks at once, the bug shows immediately.","A test can run a line without testing what can go wrong there. Choosing the right check is the part of an AI interview that the AI does not do for you."]}
];
// ---- more questions ----
const WORK=`<span class="file">worker.go</span>func (w *Worker) Run(ctx context.Context) {
	for {
		job, err := w.queue.Take(ctx)  // takes the job off the queue
		if err != nil {
			continue
		}
		go w.handle(job)
	}
}

func (w *Worker) handle(job Job) {
	for try := 1; try <= 5; try++ {
		if err := w.do(job); err == nil {
			return
		}
		time.Sleep(time.Duration(try) * time.Second)
	}
}`,LINK=`<span class="file">links.go, a link shortener</span>func (s *Store) Create(ctx context.Context, url string) (string, error) {
	code := randomCode(4)  // 4 characters, a-z and 0-9
	_, err := s.db.ExecContext(ctx,
		"INSERT INTO links (code, url) VALUES ($1, $2)", code, url)
	return code, err       // code is the primary key
}

func (s *Store) Open(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("code")
	url, err := s.find(r.Context(), code)
	if err != nil {
		http.Error(w, "not found", 404)
	}
	s.db.ExecContext(r.Context(),
		"UPDATE links SET clicks = clicks + 1 WHERE code = $1", code)
	http.Redirect(w, r, url, http.StatusMovedPermanently)
}`,BANK=`<span class="file">bank.go</span>func (b *Bank) Transfer(ctx context.Context, from, to string, amount int) error {
	var balance int
	err := b.db.QueryRowContext(ctx,
		"SELECT balance FROM accounts WHERE id = $1", from).Scan(&balance)
	if err != nil { return err }
	if balance < amount { return ErrNotEnough }

	_, err = b.db.ExecContext(ctx,
		"UPDATE accounts SET balance = balance - $1 WHERE id = $2", amount, from)
	if err != nil { return err }
	_, err = b.db.ExecContext(ctx,
		"UPDATE accounts SET balance = balance + $1 WHERE id = $2", amount, to)
	return err
}`;
Q.push(
// warm-up
{id:"loopcopy",k:"go",l:0,c:[`prices := []int{10, 20}
for _, p := range prices {
	p = p * 2
}
fmt.Println(prices)`],q:"What does this print?",o:["[10 20]","[20 40]","[20 20]","[10 40]"],
p:["The loop goes over the list. In each round, <code>p</code> holds one item."],
w:["<code>p</code> is a copy, so doubling it leaves the list alone.","To change the list, write to it by position: <code>prices[i] = prices[i] * 2</code>."]},
{id:"bycopy",k:"go",l:0,c:[`func rename(u User) {
	u.Name = "Bo"
}

u := User{Name: "Al"}
rename(u)
fmt.Println(u.Name)`],q:"What does this print?",o:["Al","Bo","An empty line","It does not compile"],
p:["<code>User</code> is a small record with a name. It is handed to a function, which changes the name."],
w:["Go hands over a copy of the record. The function changes its own copy.","To change the original, take a pointer: <code>func rename(u *User)</code>. When reading Go, the star tells you who may be changed."]},
{id:"nilptr",k:"go",l:0,c:[`// find returns nil when there is no such user
func find(id int) *User { ... }

u := find(7)
fmt.Println(u.Name)`],q:"There is no user 7. What happens?",o:["The program crashes on the last line","It prints an empty name","It prints “nil”","find stops the program with an error"],
p:["<code>*User</code> is a pointer: the address of a user, or <b>nil</b> for “no address”."],
w:["You cannot read a name from no address, so Go panics.","Check first: <code>if u == nil</code>. Better still, let <code>find</code> return an error too, so that callers are reminded."]},
{id:"intdiv",k:"go",l:0,c:[`x := 7 / 2
y := 7 / 2.0
fmt.Println(x, y)`],q:"What does this print?",o:["3 3.5","3.5 3.5","4 3.5","3 3"],
p:["Two divisions. One uses only whole numbers, the other has a decimal number in it."],
w:["Whole numbers divided by whole numbers give a whole number, and the rest is cut off, not rounded.","This hides in real code as percentages that are always 0, such as <code>done / total * 100</code>."]},
{id:"bytes",k:"go",l:0,c:[`fmt.Println(len("café"))`],q:"What does this print?",o:["5","4","8","It does not compile"],
p:["<code>len</code> gives the length of a text, but the length in what?"],
w:["<code>len</code> counts bytes, and é takes two. Count letters with <code>utf8.RuneCountInString</code>.","It matters when you cut a text to a length: you can cut a letter in half."]},
{id:"wrap",k:"go",l:0,c:[`if err != nil {
	return fmt.Errorf("load user %d: %w", id, err)
}`],q:"What is the %w for?",o:["It keeps the original error inside, so callers can still check for it","It writes the error to the log before returning it","It turns the error into a warning, so the program carries on","It adds the file and line where the error happened, so that it is easier to find later"],
p:["If something failed, return a new error with a more useful text."],
w:["The new error reads “load user 7: not found”, and still contains the original. Callers can ask <code>errors.Is(err, ErrNotFound)</code>.","With <code>%v</code> the text looks the same, but the original is gone."]},
{id:"switch",k:"go",l:0,c:[`n := 1
switch n {
case 1:
	fmt.Print("one ")
case 2:
	fmt.Print("two ")
}`],q:"What does this print?",o:["one","one two","two","Nothing, because break is missing"],
p:["<code>switch</code> picks the case that fits the value."],
w:["In Go each case ends by itself. In C, Java or JavaScript, a missing <code>break</code> would run into the next case.","It is a small thing that trips up people who read many languages."]},
// one concept
{id:"deadlock",k:"conc",l:1,c:[`func move(from, to *Account, amount int) {
	from.mu.Lock()
	defer from.mu.Unlock()
	to.mu.Lock()
	defer to.mu.Unlock()
	from.balance -= amount
	to.balance += amount
}`],q:"At the same moment, A sends money to B and B sends money to A. What can happen?",o:["Both wait for each other forever","Money is lost, because both write at once","The second transfer overwrites the first","One of them fails with a lock error"],
p:["Each account has its own lock. A transfer takes both locks, does the work, and releases them."],
w:["The first holds A and wants B. The second holds B and wants A. Neither lets go: a <b>deadlock</b>.","Fix: always lock in the same order, for example the smaller account number first."]},
{id:"wgadd",k:"conc",l:1,c:[`var wg sync.WaitGroup
for _, f := range files {
	go func() {
		wg.Add(1)
		defer wg.Done()
		upload(f)
	}()
}
wg.Wait()
fmt.Println("all uploaded")`],q:"“all uploaded” is sometimes printed too early. Why?",o:["Wait can run before the tasks have added themselves","Done is called before upload has finished","All tasks share one f, so only the last file is sent","Wait only waits for the first task to finish"],
p:["A <b>WaitGroup</b> is a counter. <code>Add</code> raises it, <code>Done</code> lowers it, and <code>Wait</code> waits until it is 0."],
w:["The tasks need a moment to start. If <code>Wait</code> comes first, the counter is still 0 and it returns at once. In my run with ten tasks, it returned early 200 times out of 200.","Fix: move <code>wg.Add(1)</code> above <code>go func()</code>. Since Go 1.22 each round has its own <code>f</code>, so that part is fine."]},
{id:"mainexit",k:"conc",l:1,c:[`func main() {
	go sendEmail("welcome")
	fmt.Println("done")
}`],q:"It prints “done”, but the email often never arrives. Why?",o:["The program ends without waiting for the background task","Background tasks cannot use the network until main has finished its work","The email is sent twice, so the server blocks it","Print blocks the background task until it is finished"],
p:["<code>go</code> starts the email in the background and moves on immediately."],
w:["When <code>main</code> returns, the whole program ends, and everything in the background with it.","Wait for it with a WaitGroup, or hand the job to a queue that survives a restart."]},
{id:"checkact",k:"conc",l:1,c:[`var rooms sync.Map  // safe for many users at once

func room(name string) *Room {
	if r, ok := rooms.Load(name); ok {
		return r.(*Room)
	}
	r := openRoom(name)
	rooms.Store(name, r)
	return r
}`],q:"Two people join the same new chat room at the same moment. What can go wrong?",o:["Each gets their own room, and they cannot see each other","The program crashes, because two tasks write to the map at once","The second person waits until the first has left","Nothing, because sync.Map is safe to share"],
p:["<code>sync.Map</code> is a lookup table that many tasks may use at once.","Look for the room. If it is missing, open one and store it."],
w:["Each single step is safe, but the steps together are not. Both can find nothing, and both open a room.","Fix: <code>LoadOrStore</code>, which does the check and the write in one step, or a lock around the whole function."]},
{id:"index",k:"db",l:1,c:[`SELECT * FROM users WHERE email = 'a@b.com'`],q:"The table has 50 million users and this takes seconds. You add an index on email. What is the price?",o:["Every new or changed email takes a little more work and space","Searching by name gets slower than it was before","The table can no longer hold two users with the same email or name","Results may be a few seconds out of date"],
p:["Without help, the database looks at every row to find the email.","An <b>index</b> is a sorted list on the side that points to the rows."],
w:["The index has to be kept up to date with each write. That is why you add one per real question, not one per column.","The lookup itself becomes a few steps instead of 50 million."]},
{id:"inject",k:"db",l:1,c:[`q := "SELECT * FROM users WHERE name = '" + name + "'"
rows, err := db.Query(q)`],q:"name comes straight from a search box. What is the main problem?",o:["A visitor can type text that changes the query itself","Names with capital letters or accents will not be found at all","The query is slow, because the text is joined first","The search fails when the box is left empty"],
p:["It builds a database question by gluing the visitor’s text into it."],
w:["Someone who types <code>' OR '1'='1</code> gets every user. This is SQL injection.","Fix: <code>db.Query(\"... WHERE name = $1\", name)</code>. The text is then only ever data."]},
{id:"notimeout",k:"fail",l:1,c:[`resp, err := http.Get("https://rates.example.com/today")
if err != nil {
	return err
}`],q:"The other server accepts the connection, but never answers. What does this code do?",o:["It waits with no time limit","It returns an error after 30 seconds","It tries again until it gets an answer","It returns an empty answer without an error"],
p:["It asks another server for today’s rates, and returns an error if that fails."],
w:["Go’s default client has no timeout. Requests pile up behind the silent server until yours stops answering too.","Fix: <code>http.Client{Timeout: 2 * time.Second}</code>, or a context with a deadline. Ask this of every call that leaves your process."]},
{id:"deferloop",k:"fail",l:1,c:[`func countLines(paths []string) (int, error) {
	total := 0
	for _, path := range paths {
		f, err := os.Open(path)
		if err != nil { return 0, err }
		defer f.Close()
		total += lines(f)
	}
	return total, nil
}`],q:"It works for 10 files and fails for 50,000. Why?",o:["No file is closed until the function ends, so it runs out","The total no longer fits in an int","Opening files that fast is blocked by the disk","Close is called too early, before the lines of the file are counted"],
p:["Open each file, count its lines, and close it.","<code>defer</code> means: when the <i>function</i> ends."],
w:["All files stay open until the end, and the system only allows so many open at once.","Fix: put the inside of the loop in its own small function, so that <code>defer</code> runs for each file."]},
{id:"erris",k:"fail",l:1,c:[`// find returns: fmt.Errorf("find user: %w", ErrNotFound)
u, err := find(id)
if err == ErrNotFound {
	return createUser(id)
}
if err != nil {
	return err
}`],q:"What happens for a user who does not exist yet?",o:["The error is returned, and no user is created","The user is created, as intended","The user is created, and the error is returned too","The program crashes on the comparison"],
p:["Look the user up. If the answer is “not found”, create one. Return any other error."],
w:["The error has been wrapped in another one, so it is no longer equal to <code>ErrNotFound</code>.","Fix: <code>errors.Is(err, ErrNotFound)</code>, which looks inside."]},
{id:"concat",k:"perf",l:1,c:[`report := ""
for _, row := range rows {
	report += row.Text() + "\\n"
}`],q:"It is quick for 100 rows and painfully slow for 100,000. Why?",o:["Each round copies the whole report so far","Reading 100,000 rows takes that long anyway","The text is too long for a string in Go","Adding a line break each time doubles the work"],
p:["It builds one long text by adding a line in each round."],
w:["A string cannot be changed, so <code>+=</code> makes a new one and copies everything. The work grows with the square of the rows.","Fix: <code>strings.Builder</code>. In my run, 20,000 lines took 1.3 seconds with <code>+=</code> and half a millisecond with a builder."]},
{id:"blocked",k:"perf",l:1,c:[],q:"Every request must check whether the user is on a list of 10 million blocked ids. The list fits in memory. How do you keep it?",o:["In a set, so each check is about one step","In a list, scanned with several goroutines","In a file, read again for each request","In a list, with the newest ids first"],
p:["The question is how much work one check takes when the list is very long."],
w:["A set (in Go, <code>map[int64]struct{}</code>) goes straight to the id, however many there are.","A sorted list with binary search, about 24 steps, is also fine and uses less memory. Scanning is not."]},
{id:"ttl",k:"cache",l:1,c:[],q:"Prices are cached for 60 seconds. One was cached at 12:00:10. The shop changes it in the database at 12:00:20. When do customers see the new price?",o:["From about 12:01:10","From 12:00:20","From about 12:01:20","Only after the cache is emptied by hand"],
p:["<b>Cached for 60 seconds</b> means: keep the copy, and throw it away 60 seconds after it was stored."],
w:["The clock starts when the copy was stored. The cache does not know that the database changed.","So the lifetime is a promise: “at most about 60 seconds old”. Whether that is acceptable is a question for the business, and a good one to ask in an interview."]},
{id:"noerr",k:"review",l:1,c:[`func Price(id string) (int, error) {
	return prices[id], nil
}`],q:"The AI’s summary says: “Returns the price, or an error if the item does not exist.” What does it really do?",o:["For an unknown item it returns 0 and no error","For an unknown item it returns an error, as described","For an unknown item it crashes","For an unknown item it returns the last known price"],
p:["<code>prices</code> is a lookup table (a map). The function returns what it finds there, and always “no error”."],
w:["The function <i>can</i> return an error, so the summary assumed that it does. A missing item would be sold for nothing.","Summaries describe what code is meant to do. Ask for the exact line that proves the claim."]},
// real situations
{id:"laststock",k:"db",l:2,c:[`var stock int
db.QueryRow("SELECT stock FROM items WHERE id=$1", id).Scan(&stock)
if stock == 0 { return ErrSoldOut }
db.Exec("UPDATE items SET stock=$1 WHERE id=$2", stock-1, id)`],q:"One is left, and two people buy at the same moment. What fixes it best?",o:["UPDATE ... SET stock = stock - 1 WHERE id = $1 AND stock > 0, then see if a row changed","Read the stock once more, right before the update","Put a mutex around these lines in the Go code, so that only one buyer at a time gets through","Show the stock on the page, so buyers know that it is the last one"],
p:["Read how many are left. If none, stop. Otherwise write back one less."],
w:["Both read 1, both write 0, and the item is sold twice. Checking and changing in one statement closes the gap.","A mutex works only while there is a single server. Reading again just makes the gap smaller."]},
{id:"nplus1",k:"db",l:2,c:[`orders := loadOrders(day)            // 500 orders
for i, o := range orders {
	orders[i].Customer = loadCustomer(o.CustomerID)  // 2 ms
}`],q:"This page takes over a second. What do you change first?",o:["Fetch all the customers with one query","Add an index on the customer’s id","Show the page first, then load the orders","Move to a bigger database server"],
p:["Load the day’s orders, then ask the database for each customer, one at a time."],
w:["500 trips of 2 ms make one second. One query with a list of ids, or a join, is one trip.","It is called the N+1 problem. An index does not help: 2 ms is already quick, there are just 500 of them."]},
{id:"offset",k:"db",l:2,c:[`SELECT * FROM posts
ORDER BY created_at DESC
LIMIT 20 OFFSET 200000`],q:"Page 1 is quick, page 10,000 is slow. What is the usual fix?",o:["Ask for the 20 posts older than the last one shown","Raise LIMIT to 100, so there are fewer pages","Cache every page for an hour","Sort the posts in the Go code instead of in the database"],
p:["Newest posts first. Skip 200,000 of them, then give 20."],
w:["To skip 200,000 rows, the database still has to walk past them. <code>WHERE created_at &lt; $1</code> with an index jumps to the right place.","It also stops people seeing a post twice when new ones arrive. The price: no jumping straight to page 500. In real code, add the id to break ties."]},
{id:"txcall",k:"db",l:2,c:[`tx, _ := db.Begin()
tx.Exec("UPDATE orders SET status='paying' WHERE id=$1", id)
err := pay.Charge(card, amount)    // another company, 0.2 to 20 s
if err != nil { tx.Rollback(); return err }
tx.Exec("UPDATE orders SET status='paid' WHERE id=$1", id)
return tx.Commit()`],q:"When the payment company is slow, the whole shop stops working. Why?",o:["Each waiting payment holds a database connection and a locked row","The payment company blocks all requests from the shop","Rolling back a transaction locks the whole database until it is done","The status is written twice, so the updates collide"],
p:["A <b>transaction</b> groups changes, so that all of them happen or none.","This one starts, calls another company in the middle, and then finishes."],
w:["The transaction stays open during the call. A few dozen slow payments use up all connections, and pages that have nothing to do with payments wait.","Fix: save “paying” and commit, then call, then save the result. A background check cleans up orders stuck in “paying”."]},
{id:"storm",k:"fail",l:2,c:[],q:"A service was down for a minute. As soon as it is back, it falls over again. Its 10,000 clients all try again exactly one second after a failure. What helps most?",o:["Wait longer after each failure, and by a random amount","Try again faster, so that the waiting work is cleared sooner","Give each client a longer timeout","Let every client try only at the start of a minute"],
p:["Clients that fail together also try again together."],
w:["They come back as one wave, every second. Waiting longer each time lowers the load, and the random part (<b>jitter</b>) spreads the wave out.","Also limit the number of tries. Trying at the start of a minute makes the wave worse."]},
{id:"ackfirst",k:"fail",l:2,c:[`msg := queue.Receive()
queue.Ack(msg)          // "I have it, you can delete it"
makeInvoice(msg.OrderID)`],q:"Once in a while an order has no invoice. There is no error anywhere. What is the likely cause?",o:["The worker stopped after Ack, and the message was gone","Two workers got the same message, and each left it to the other","The queue delivers messages in the wrong order","The invoice was made twice, and one was deleted"],
p:["Take a message, tell the queue that it is handled, then do the work."],
w:["If the worker is restarted between the two lines, the queue has already forgotten the message.","Fix: do the work first, then <code>Ack</code>. The price is that a message can now come twice, so the work must be safe to repeat."]},
{id:"twice",k:"fail",l:2,c:[],q:"A worker adds 50 bonus points per order. The queue may deliver a message twice. What makes sure that points are added once?",o:["Save the message id in the same transaction as the points, and skip known ids","Check that the last message was a different one","Acknowledge the message before adding the points","Run only one worker, so that messages come one by one and none is handled twice"],
p:["Queues usually promise “at least once”: nothing gets lost, but repeats are possible."],
w:["Points and id are saved together or not at all, so a repeat is always recognised.","With one worker, the repeat still arrives. Acknowledging first swaps repeats for losses."]},
{id:"delfirst",k:"cache",l:2,c:[`func SetPrice(id string, price int) error {
	cache.Delete(id)
	return db.SavePrice(id, price)
}`],q:"Now and then the old price stays in the cache after a change. How?",o:["Between the two lines, a reader loads the old price and caches it again","Delete only marks the item and does not remove it","SavePrice fails, so the new price is lost, and nobody notices the error","The cache is faster than the database, so it stores the price first"],
p:["Remove the cached copy, then save the new price. Readers load missing prices from the database and cache them."],
w:["A reader who comes in between finds the cache empty, and the old price in the database.","Fix: save first, then delete. A tiny gap remains, so keep an expiry time as a safety net."]},
{id:"mixed",k:"cache",l:2,c:[`func accountPage(w http.ResponseWriter, r *http.Request) {
	if page, ok := cache.Get(r.URL.Path); ok {   // "/account"
		w.Write(page)
		return
	}
	page := render(currentUser(r))
	cache.Set(r.URL.Path, page)
	w.Write(page)
}`],q:"The AI added this cache, and the page got much faster. What do you say?",o:["Stop: people will see each other’s account page","Good, but the pages should expire sooner than this","Good, but the cache needs more memory","Stop: writing the page twice breaks it"],
p:["If this address is in the cache, send the stored page. Otherwise build it for this user and store it."],
w:["Everyone’s account page has the same address, so the first visitor’s page goes to all.","Put the user id in the key, or do not cache personal pages at all. Ask of every cache key: what else does the answer depend on?"]},
{id:"sessions",k:"scale",l:2,c:[`var sessions = map[string]User{}   // filled at login`],q:"After going from one server to four, people are logged out at random. Why?",o:["Only the server that they logged in on knows them","Four servers empty the map four times as fast","The login page is now cached by the servers","The servers’ clocks differ, so logins expire early"],
p:["Logged-in users are remembered in the memory of the program."],
w:["The next request may land on another server, which has never seen this user.","Fix: keep sessions in a shared store, or in a signed cookie. Anything kept in memory has this question to answer before you add a second server."]},
{id:"cron",k:"scale",l:2,c:[`func main() {
	go every(24*time.Hour, sendDailyReport)
	serve()
}`],q:"The service runs on 5 servers. What do customers notice?",o:["They get the daily report 5 times","They get the report on every fifth day","The report is sent once, by the fastest server","The report is split into 5 parts"],
p:["At start, each program begins a daily timer that sends the report. Then it serves web pages."],
w:["Every copy of the program has its own timer.","Fix: before sending, claim “report for 23 December” in the database, with a unique key. Only one server succeeds. There is a second flaw: the timer starts again with every deploy."]},
{id:"backlog",k:"scale",l:2,c:[],q:"1,000 jobs arrive each second. One worker does 20 a second. There are 1,000,000 jobs waiting, and you now run 60 workers. How long until the backlog is gone?",o:["About 83 minutes","About 14 minutes","About 17 hours","Never, it keeps growing"],
p:["Work out how much the workers can do each second, and how much of that is needed for new jobs."],
w:["60 × 20 = 1,200 a second. New jobs need 1,000, so 200 are left for the backlog. 1,000,000 / 200 = 5,000 seconds.","With 50 workers it would never shrink. The spare capacity counts, not the total."]},
{id:"bigfile",k:"perf",l:2,c:[`data, err := os.ReadFile("visits.log")   // 5 GB
if err != nil { return err }
for _, line := range strings.Split(string(data), "\\n") {
	count(line)
}`],q:"The server has 2 GB of memory, and the program is killed. What is the best fix?",o:["Read the file line by line","Split the text over several goroutines","Compress the file before reading it","Clear data after the loop has finished"],
p:["Read the whole file into memory, cut it into lines, and count each one."],
w:["It needs the file twice, once as bytes and once as text, but only ever uses one line. With <code>bufio.Scanner</code>, memory stays small whatever the size.","Goroutines would share the same problem, because the file is already in memory by then."]},
{id:"tail",k:"perf",l:2,c:[],q:"A page asks 50 services at the same time and waits for all of them. Each is slow just 1 time in 100. How many page views are slow?",o:["About 4 in 10","About 1 in 100","About 1 in 2,500","Nearly all of them"],
p:["The page is only as fast as the slowest of the 50 answers."],
w:["The chance that all 50 are quick is 0.99 multiplied by itself 50 times, about 0.6. So about 40% of the pages are slow.","That is why people look at the slowest 1% (<b>p99</b>) and not only the average. Ways out: ask fewer services, or show the page without the late answers."]},
{id:"recover",k:"review",l:2,c:[`func handleOrder(o Order) {
	defer func() { recover() }()   // added by the AI
	total := prices[o.Item].Amount * o.Count
	save(o, total)
}`],q:"You asked the AI to fix a crash on some orders. The crash is gone. What is true now?",o:["Those orders disappear, and nobody is told","Those orders are saved with a total of 0","Those orders are tried again a moment later","The cause is fixed, since nothing crashes"],
p:["<code>recover()</code> catches a crash (panic) and carries on. The rest works out a total and saves the order.","<code>prices</code> holds pointers, so an unknown item gives nil."],
w:["The crash still happens. The function stops before <code>save</code>, silently. A loud problem has become a quiet one.","Send it back: ask which order crashes and why, and return an error for unknown items."]},
{id:"testedit",k:"review",l:2,c:[`<span class="file">What the AI changed to make the test pass</span>  got := Discount(100, "VIP")
- if got != 90 {
+ if got != 100 {
      t.Errorf("got %d", got)
  }`],q:"The test failed, and now it passes. What do you do first?",o:["Find out what a VIP should pay, then decide which side was wrong","Accept it, because all tests are green again","Undo it, because a test must never be changed to make the code pass","Ask the AI to add more tests like this one"],
p:["The minus line was taken out and the plus line put in. The test used to expect 90, and now expects 100."],
w:["The code no longer gives VIPs a discount, and the test has been changed to agree. Either could be right. Only the requirement can tell you.","So look at changed tests first in any AI change. A test that is made to fit the code checks nothing."]},
{id:"bench",k:"review",l:2,c:[],q:"The AI says: “My version is 10 times faster.” It ran the old version once, then the new one once, on the same data. What do you ask for?",o:["Both versions several times, each from the same starting state","The same run on a faster computer","A longer explanation of what makes the new version so much faster","The new version once more, to confirm the number"],
p:["Think about what the first run leaves behind for the second one."],
w:["The first run may have warmed things up: the file is in memory, the connections are open, the database has the rows at hand. The new version might get all of that for free.","Repeat both, in turns, and look at the spread. In Go: <code>go test -bench . -count 10</code>."]},
// mini codebases
{id:"spin",k:"conc",l:3,c:[WORK],q:"When the service is told to stop, ctx is cancelled. Instead of stopping, one processor runs at 100%. Why?",o:["Take now fails at once, and continue starts the loop again","handle keeps retrying the same job without a pause","Take waits for one last job that never arrives","Every job starts its own goroutine, and those now block each other"],
p:["<code>Run</code> takes jobs off a queue forever, and starts a background task for each.","<code>handle</code> tries a job up to five times, waiting longer after each failure.","<code>ctx</code> carries the signal “time to stop”. Once it is cancelled, calls that use it return an error at once."],
w:["Every error is treated as “just try again”, also the one that means “stop”. A loop like this went round 1.6 million times in a tenth of a second when I ran it.","Fix: <code>if ctx.Err() != nil { return }</code>, and a short pause after other errors."]},
{id:"vanish",k:"fail",l:3,c:[WORK],q:"After each deploy, a few jobs are never done. What is the cause?",o:["Jobs already taken off the queue die with the old program","The queue is emptied each time a new version starts","The new version marks jobs as finished that the old one was still doing","Jobs are retried five times, which takes too long"],
p:["<code>Run</code> takes jobs off a queue, and starts a background task for each.","A deploy stops the old program and starts a new one."],
w:["<code>Take</code> removes the job, and the work happens later in the background. Nothing waits for that work when the program stops.","Two fixes that belong together: on stop, take no new jobs and wait for the running ones. And remove a job from the queue only when it is done, for real crashes."]},
{id:"dropped",k:"fail",l:3,c:[WORK],q:"One job contains bad data and can never succeed. What happens to it?",o:["After five tries it is gone, with no trace","It is put back at the end of the queue","It blocks all jobs that come after it","It is tried again every five seconds, forever"],
p:["Look at <code>handle</code>: try the job up to five times, and return as soon as it works."],
w:["The loop ends and the function returns, without a log line or a record. You hear about it from a customer.","Fix: after the last try, store the job with its error in a separate place, often called a <b>dead letter queue</b>, and raise an alert."]},
{id:"codes",k:"scale",l:3,c:[LINK],q:"The service has grown to 800,000 links. What do people notice when they make a new one?",o:["Nearly half of the time it fails with an error","It gets slower, but always works","New links sometimes open somebody else’s page","Nothing yet; 4 characters are enough for billions"],
p:["<code>Create</code> makes up a random code of 4 characters and stores it with the address.","A <b>primary key</b> must be unique. Storing a second row with the same code is refused."],
w:["36 × 36 × 36 × 36 is about 1.68 million codes, and 800,000 of them, 48%, are taken. A random pick hits a taken one almost every second time.","Fix: 7 characters give 78 billion codes. Also try again with a new code when one is taken."]},
{id:"noreturn",k:"go",l:3,c:[LINK],q:"Someone opens a link that does not exist. What does Open do?",o:["Sends “not found”, then still runs the update and the redirect","Sends “not found” and stops, as it should","Crashes at the redirect, because url was never given a value","Sends the visitor to the start page"],
p:["<code>Open</code> looks up the address for a code, counts the click, and sends the visitor on.","<code>http.Error</code> writes an error page. Does it also end the function?"],
w:["<code>http.Error</code> only writes the answer. Without a <code>return</code> after it, the function carries on.","I ran it: the visitor does see a 404, so a quick test looks fine. But the database gets a useless write for every wrong link."]},
{id:"perm",k:"cache",l:3,c:[LINK],q:"The click counts are far too low, although every redirect works. Why?",o:["Browsers remember a permanent redirect, so repeat visits never reach the server","The update is slow, so at busy times some clicks are dropped before they are saved","Clicks are only counted when the link was just created","Two clicks at the same moment are counted as one"],
p:["<code>StatusMovedPermanently</code> (301) tells the browser: this address has moved for good."],
w:["The browser keeps the answer and goes straight to the target next time. It is a cache that you do not control.","Use a temporary redirect (302). The price is more traffic, because every click comes to you. The counting itself is safe: <code>clicks = clicks + 1</code> is one step."]},
{id:"hotrow",k:"db",l:3,c:[LINK],q:"One link goes viral, with 5,000 clicks a second. That link gets very slow, while others are fine. What is the best fix?",o:["Add up clicks in memory and write the sum once a second","Add an index on the clicks column","Put the update and the redirect together in one transaction","Store the links in several databases, by code"],
p:["Every click changes one number in the row of that link, before the visitor is sent on."],
w:["All 5,000 updates want the same row, and only one can change it at a time, so visitors queue up. One write a second does the same job. If a server crashes, you lose about a second of clicks.","Splitting by code does not help, because this one row is still in one place. An index on clicks makes each update do more work."]},
{id:"halfway",k:"db",l:3,c:[BANK],q:"The server loses power between the two UPDATE lines. What is the state of the accounts?",o:["The money has left one account and arrived nowhere","Nothing has changed, because the function did not finish","The money is in both accounts","The database undoes the first update when it restarts"],
p:["Check that there is enough money, take it from one account, add it to the other."],
w:["Each statement is saved for good by itself. The database does not know that they belong together.","Fix: put them in one <b>transaction</b>: <code>BeginTx</code>, both updates, then <code>Commit</code>. Then it is both or neither."]},
{id:"overdraw",k:"db",l:3,c:[BANK],q:"You put everything in one transaction, with the database’s default settings. The account has 100. Two transfers of 80 run at the same moment. What can happen?",o:["Both go through, and the balance is −60","The second one always waits, then fails with ErrNotEnough","Both fail, because they touch the same row","One is lost, and the balance is 20"],
p:["Assume PostgreSQL, whose default is called “read committed”.","A transaction makes the changes all-or-nothing. Does it also make others wait while you <i>read</i>?"],
w:["Both read 100 and both pass the check. The updates then run one after the other: 100, 20, −60. A transaction alone does not protect a decision that is based on an earlier read.","Fix: <code>... AND balance >= $1</code> in the update, and check that a row changed. Or lock the row when reading, with <code>SELECT ... FOR UPDATE</code>."]},
{id:"negative",k:"review",l:3,c:[BANK],q:"The AI wrote tests for a normal transfer, too little money, and an unknown sender. All pass. Which missing case is the most dangerous?",o:["A negative amount: it takes money from the other person","An amount of 0: it does nothing, but costs two updates","A very long account name: the query gets too big for the database","The same transfer twice: the balance is checked again"],
p:["Try it with real numbers: I have 100, Bob has 1,000, and I “send” Bob −500."],
w:["100 is not less than −500, so the check passes. Then I get 100 + 500, and Bob gets 1,000 − 500. Anyone can empty any account.","Fix: refuse amounts of 0 or less. An AI’s tests tend to cover what the code already thinks about, so add the inputs that nobody mentioned."]}
);
// add(id, topic, level, code, question, [right, wrong, wrong, wrong], [plain words], [why])
const add=(id,k,l,c,q,o,p,w)=>Q.push({id,k,l,c:c?[].concat(c):[],q,o,p,w});
// ---- warm-up ----
add("zero","go",0,`var n int
var s string
fmt.Println(n, s == "")`,"What does this print?",["0 true","nil false","0 false","It does not compile, because nothing was set"],["Two variables are declared, but never given a value."],["In Go every variable starts with a zero value: 0 for numbers, empty text for strings, nil for pointers.","So “not set” and “set to 0” look the same. That causes bugs in settings and in JSON."]);
add("window","go",0,`a := []string{"a", "b", "c", "d"}
fmt.Println(a[1:3])`,"What does this print?",["[b c]","[a b c]","[b c d]","[a b]"],["Counting starts at 0. <code>a[1:3]</code> cuts out a part of the list."],["From position 1 up to, but not including, position 3.","So <code>a[:n]</code> gives the first n items, and the length is the second number minus the first."]);
add("appendlost","go",0,`list := []int{1, 2, 3}
append(list, 4)
fmt.Println(list)`,"What happens?",["It does not compile","It prints [1 2 3 4]","It prints [1 2 3]","It prints [4 1 2 3]"],["<code>append</code> adds an item and hands back the longer list."],["The result of <code>append</code> is thrown away, and Go refuses to build that.","Right: <code>list = append(list, 4)</code>."]);
add("rangei","go",0,`for i := range []string{"x", "y", "z"} {
	fmt.Print(i, " ")
}`,"What does this print?",["0 1 2","x y z","1 2 3","0 x 1 y 2 z"],["<code>range</code> goes over a list. It can give the position and the item."],["With a single variable you get the position. For the item, write <code>for _, s := range ...</code>.","A common slip when reading quickly."]);
add("ptradd","go",0,`func addOne(n *int) { *n = *n + 1 }

x := 1
addOne(&x)
fmt.Println(x)`,"What does this print?",["2","1","An address in memory","It does not compile"],["<code>&x</code> means “where x lives”. <code>*n</code> means “the value that lives there”."],["The function gets the address, so it changes the original.","Without the star it would change a copy, and x would stay 1."]);
add("maporder","go",0,`ages := map[string]int{"Al": 30, "Bo": 25, "Cy": 41}
for name := range ages {
	fmt.Println(name)
}`,"In which order do the names come out?",["Any order, and it can differ from run to run","The order in which they were written into the map","From A to Z","From youngest to oldest"],["A map is a lookup table. The loop visits every name in it."],["Go mixes the order on purpose, so that nobody relies on it.","If order matters, collect the names and sort them. A test that depends on map order fails now and then."]);
add("capital","go",0,`package money

func Round(x float64) float64 { ... }
func parse(s string) float64 { ... }`,"You use this package from another one. What can you call?",["Only money.Round","Only money.parse","Both of them","Neither, until the package lists what it exports"],["Look at the first letter of each name."],["A capital letter means: visible from outside. A small letter means: private to the package.","So when you review a package, names with a capital are its promise to others."]);
add("ifshort","go",0,`if n := len("abc"); n > 5 {
	fmt.Println("long")
} else {
	fmt.Println("short", n)
}`,"What does this print?",["short 3","long","short","It does not compile, because n is not known in else"],["Before the semicolon, a variable is made. After it comes the test."],["<code>n</code> lives in the whole if and else, and disappears after it.","You will see this form all the time: <code>if err := save(); err != nil</code>."]);
add("iface","go",0,`type Shape interface {
	Area() float64
}`,"What must a type Square do to count as a Shape?",["Have a method Area that returns a float64","Say “implements Shape” in its definition","Be registered in a list of shapes","Contain a Shape as its first field"],["An <b>interface</b> is a list of methods that somebody needs."],["In Go, having the methods is enough. No declaration is needed.","This is why tests can swap in a fake database: it only needs the same methods."]);
add("shadow","go",0,`x := 1
if true {
	x := 2
	x++
}
fmt.Println(x)`,"What does this print?",["1","2","3","It does not compile, because x exists twice"],["<code>:=</code> makes a new variable. A single <code>=</code> changes an existing one."],["Inside the braces a second x is made, which disappears at the closing brace.","The dangerous version is <code>err := ...</code> inside an if: the outer err stays empty."]);
add("idem","fail",0,"","An action is called “idempotent”. What does that mean?",["Doing it twice has the same effect as doing it once","It cannot fail once it has started","It is always finished in the same amount of time","It can be undone at any later moment, without a trace"],["Think of a light switch marked “on”, compared with one marked “change”."],["“Set the price to 10” is idempotent. “Raise the price by 1” is not.","It matters because networks lose answers, so everything gets sent twice sooner or later."]);
add("panicerr","fail",0,"","In Go, how does an error differ from a panic?",["An error is a value you can handle; a panic stops the normal flow","An error is written to a file; a panic is shown on the screen","An error comes from the network; a panic comes from the disk","They are two words for the same thing"],["Both mean that something went wrong. The question is what happens next."],["A function returns an error, and the caller decides. A panic unwinds the program, and unless something recovers it, everything stops.","Expected trouble, such as a missing file, should be an error."]);
add("mutex","conc",0,"","What does a mutex do?",["It lets only one task at a time into a piece of code","It makes several tasks start at the same moment","It joins the results of several tasks into a single one","It keeps a copy of the data for each task"],["Picture a room with a single key."],["Whoever holds the key works, and the others wait at the door.","It protects only if <i>everyone</i> who touches the data uses the same key."]);
add("chan","conc",0,`ch := make(chan int)
go func() { ch <- 42 }()
fmt.Println(<-ch)`,"What does this print?",["42","0","Nothing, it waits forever","An address in memory"],["<code>ch <- 42</code> puts a value in, and <code><-ch</code> takes one out. <code>go</code> runs the sender in the background."],["The main task waits until the background task hands over the number.","Without <code>go</code>, it would wait forever, because nobody would be there to take the value."]);
add("hits","cache",0,"","1,000 requests a second arrive, and 90% are answered from the cache. How many reach the database?",["100 a second","900 a second","1,000 a second","90 a second"],["The cache answers 90 of every 100. The rest goes on."],["The missing 10% is what the database feels.","So the rate of misses is the number to watch, not the rate of hits."]);
add("pk","db",0,"","What does the primary key of a table do?",["It identifies each row, and no two rows share it","It is the password for reading the table","It decides who is allowed to change a row","It is the first column, whatever it contains"],["Think of an order number."],["The database refuses a second row with the same key.","That refusal is useful: it can stop the same order being stored twice."]);
add("latency","perf",0,"","One request takes 100 ms, and the server handles 5,000 a second. Which number is the latency?",["100 ms","5,000 a second","Both together","Neither: latency is the distance to the server"],["One number is about a single request. The other is about all of them."],["<b>Latency</b> is how long one takes. <b>Throughput</b> is how many get done.","You can improve one without the other. More servers raise throughput, but one request still takes 100 ms."]);
add("lb","scale",0,"","What does a load balancer do?",["It spreads requests over several servers","It stores answers, so that servers have less to do","It makes a slow server run faster","It copies data from one database to another"],["It stands between the visitors and your servers."],["It also stops sending requests to a server that no longer answers.","It only helps if any server can handle any request."]);
add("green","review",0,"","All tests are green. What do you know for sure?",["The cases that somebody wrote down work","The program has no bugs","Every line of the code has been tried","The program is fast enough for real use"],["A test is one example with an expected result."],["Tests say nothing about cases that nobody thought of.","So ask “which case is missing?” before you ask “are they green?”."]);
add("diffread","review",0,`- timeout := 30 * time.Second
+ timeout := 3 * time.Second`,"An AI’s change contains these two lines. What happened?",["The time limit went from 30 seconds down to 3","The time limit went from 3 seconds up to 30","Two time limits are now used, one after the other","A new time limit was added, and nothing was removed"],["In a <b>diff</b>, minus lines were taken out, and plus lines were put in."],["One missing zero, and slow but healthy calls start to fail.","Reading diffs is most of reviewing AI work, and small numbers are easy to miss."]);
// ---- one concept: Go ----
add("nilmap","go",1,`var scores map[string]int
scores["Al"] = 10
fmt.Println(scores["Al"])`,"What happens?",["The program crashes on the second line","It prints 10","It prints 0","It does not compile, as the map was never made"],["A lookup table is declared. Has it been made yet?"],["A declared map is nil. Reading from it is allowed, but writing to it panics.","Make it first: <code>scores := map[string]int{}</code>. Often seen when a struct has a map field that nobody set."]);
add("copyn","go",1,`dst := make([]int, 2)
n := copy(dst, []int{1, 2, 3})
fmt.Println(n, dst)`,"What does this print?",["2 [1 2]","3 [1 2 3]","3 [1 2]","2 [0 0 1 2]"],["<code>dst</code> has room for two numbers. <code>copy</code> says how many it copied."],["<code>copy</code> never makes the target longer. It stops when one side is full.","Forgetting to make room gives a silent copy of nothing."]);
add("deferarg","go",1,`x := 1
defer fmt.Println(x)
x = 2`,"What does this print at the end?",["1","2","1 and then 2","Nothing, because x has changed"],["<code>defer</code> runs the call when the function ends. When does it look at x?"],["The arguments are worked out at the <code>defer</code> line, and only the call itself is delayed.","This is why <code>defer log(time.Since(start))</code> always shows about zero. Wrap it: <code>defer func() { ... }()</code>."]);
add("valrecv","go",1,`type Counter struct{ n int }

func (c Counter) Add() { c.n++ }

c := Counter{}
c.Add()
c.Add()
fmt.Println(c.n)`,"What does this print?",["0","2","1","It does not compile"],["<code>Add</code> belongs to Counter. Look closely at <code>(c Counter)</code>: there is no star."],["Without the star, the method works on a copy each time.","Right: <code>func (c *Counter) Add()</code>. When a change “does not stick”, check this first."]);
// ---- concurrency ----
add("sendclosed","conc",1,`close(results)
results <- "late answer"`,"What does the second line do?",["It crashes the program","It waits until somebody opens the channel again","It drops the value silently","It opens the channel again"],["<code>close</code> says: nothing more will be sent on this channel."],["Sending on a closed channel panics.","So the rule is: the sender closes, never the receiver, and only when all senders are finished."]);
add("noclose","conc",1,`lines := make(chan string)
go func() {
	for _, s := range read() {
		lines <- s
	}
}()
for s := range lines {
	fmt.Println(s)
}
fmt.Println("finished")`,"All lines are printed, but “finished” never is. Why?",["Nobody closes the channel, so the loop waits for more","The background task crashes after the last line","The channel is too small to hold all the lines at once","Printing from two tasks at once blocks the program"],["One task sends lines. The other takes them out, in a loop that ends when the channel is closed."],["<code>range</code> over a channel only ends at <code>close(lines)</code>. Add it after the sending loop.","Here Go notices that everybody is waiting, and stops with “all goroutines are asleep”. In a bigger program it just hangs."]);
add("lostcount","conc",1,`count := 0
var wg sync.WaitGroup
for i := 0; i < 1000; i++ {
	wg.Add(1)
	go func() {
		defer wg.Done()
		count++
	}()
}
wg.Wait()
fmt.Println(count)`,"What can it print?",["1000 or less, and it changes between runs","Always 1000, because Wait waits for everyone","Always 0, because the tasks work on copies","More than 1000, when two tasks count twice"],["1,000 background tasks each add one to the same number."],["<code>count++</code> is read, add, write. Two tasks can read the same number, and then one addition is lost.","Fix: <code>atomic.Int64</code>, or a mutex. <code>go test -race</code> finds this."]);
add("semaphore","conc",1,`slots := make(chan struct{}, 10)
for _, u := range urls {
	slots <- struct{}{}
	go func() {
		defer func() { <-slots }()
		fetch(u)
	}()
}`,"What is slots for?",["At most 10 fetches run at the same time","Only the first 10 addresses are fetched","Each fetch gets 10 tries","The results are collected in groups of 10"],["A channel with room for 10. Each task puts something in before it starts, and takes it out when it is done."],["When 10 are inside, the loop waits until one leaves.","It protects the other side, too: a website or a database that you would otherwise flood."]);
add("ctxunused","conc",1,`func report(ctx context.Context, rows []Row) string {
	out := ""
	for _, r := range rows {
		out += slowFormat(r)
	}
	return out
}`,"You call it with a context that ends after 2 seconds. What happens after 2 seconds?",["Nothing, it carries on until it is done","It returns the part that it has finished so far","It stops with an error","It crashes, because ctx was never used"],["A <b>context</b> carries a signal such as “time is up”. Does anyone here look at it?"],["A context cannot stop code by force. The code has to check it.","In the loop: <code>if ctx.Err() != nil { return ... }</code>. A context in the list of parameters proves nothing."]);
// ---- failures ----
add("errshadow","fail",1,`func load(useBackup bool) error {
	err := readMain()
	if useBackup {
		err := readBackup()
		if err != nil {
			log.Println(err)
		}
	}
	return err
}`,"Reading the main copy works, and the backup fails. What does load(true) return?",["No error","The error from the backup","Both errors, joined together","It does not compile, because err exists twice"],["Look for <code>:=</code> and where the braces end."],["The inner <code>err :=</code> is a new variable. The outer one is still empty, and that one is returned.","Fix: <code>err = readBackup()</code>. It compiles either way, so only a careful reader or a test finds it."]);
add("fatal","fail",1,`http.HandleFunc("/report", func(w http.ResponseWriter, r *http.Request) {
	rep, err := build(r.FormValue("month"))
	if err != nil {
		log.Fatal(err)
	}
	w.Write(rep)
})`,"Somebody asks for the month “banana”. What happens?",["The whole server stops, for everybody","That person sees an error page","The error is logged, and the page stays empty","The server restarts this request by itself"],["<code>log.Fatal</code> writes a message, and then?"],["It ends the whole program. One bad request takes everybody offline.","In a request handler: <code>http.Error(w, \"bad month\", 400)</code>, then <code>return</code>. Keep Fatal for the start of a program."]);
add("bodyclose","fail",1,`func ping(url string) error {
	resp, err := http.Get(url)
	if err != nil {
		return err
	}
	if resp.StatusCode != 200 {
		return errors.New("unhealthy")
	}
	return nil
}`,"It is called every second. After some hours the program can no longer open connections. What is missing?",["resp.Body.Close()","A check that resp is not nil","A second try when the status is not 200","A pause between two calls"],["Ask for a page, look at the status, and return."],["Until the body is closed, the connection stays open and cannot be reused.","Put <code>defer resp.Body.Close()</code> right after the error check. The same goes for files and database rows."]);
add("status500","fail",1,`resp, err := http.Get(url)
if err != nil {
	return err
}
defer resp.Body.Close()
return json.NewDecoder(resp.Body).Decode(&price)`,"The other server answers with status 500 and an error page. What is err after the first line?",["Empty, because an answer did arrive","An error with the text “500”","An error that says that the page is not JSON","A timeout error"],["Does <code>err</code> mean “the call failed”, or “I did not like the answer”?"],["For Go, a 500 is an answer like any other. You have to look at <code>resp.StatusCode</code>.","Here you are lucky if the page is not JSON. If the error page is JSON, the price quietly stays 0."]);
add("retrywhich","fail",1,"","Which answer from another service is worth trying again a moment later?",["503, service unavailable","400, bad request","401, not logged in","404, not found"],["Ask: could the same question get a different answer in a second?"],["503 is about the server’s state, and that can change.","The others are about your request. Sending it again unchanged gives the same answer and more load."]);
// ---- caching ----
add("halve","cache",1,"","Your cache answers 90% of requests. You improve it to 95%. What happens to the load on the database?",["It halves","It drops by 5%","It drops by a tenth","It hardly changes, 90% was already good"],["Look at the part that is <i>not</i> answered by the cache."],["Misses go from 10% to 5%, which is half.","It works the other way round, too: falling from 95% to 90% doubles the load."]);
add("lru","cache",1,`c := NewLRU(2)     // room for two
c.Put("A", 1)
c.Put("B", 2)
c.Get("A")
c.Put("C", 3)`,"An LRU cache throws out what was used least recently. What is left?",["A and C","B and C","A and B","Only C"],["There is room for two. Reading counts as using."],["A was read after B was stored, so B has been unused for longest.","LRU works because things that were used recently are likely to be used again. One big scan over everything ruins it."]);
add("whatcache","cache",1,"","Which of these is the best thing to cache for an hour?",["The list of countries in a sign-up form","The exact number left in stock, at checkout","A customer’s account balance","A one-time login code"],["Good for a cache: read often, changed rarely, and harmless when a bit old."],["Everybody loads the countries, and they almost never change.","For the others, an old answer costs money or locks somebody out."]);
add("negcache","cache",1,"","A robot asks for thousands of products that do not exist, the same ones over and over. Your cache stores only products that were found. What helps?",["Also cache “does not exist”, for a short time","Give the cache more memory","Make cached products last longer","Load all products into the cache at the start"],["What does the cache do with an answer of “nothing there”?"],["Every such request misses and goes to the database. Remembering the “no” for a minute stops that.","Keep it short, because the product may be created soon. If the ids are random each time, limit the robot instead."]);
add("forever","cache",1,`var seen = map[string]Result{}

func lookup(q string) Result {
	if r, ok := seen[q]; ok {
		return r
	}
	r := search(q)
	seen[q] = r
	return r
}`,"It runs as a small service, one request at a time. What happens over the weeks?",["Memory grows until the program is killed","Lookups get slower with every new entry","The oldest results are thrown away","Nothing, it only gets faster"],["Remember every answer. Is anything ever removed?"],["A cache without a limit is a memory leak with a nice name.","Give it a maximum size or an expiry time. The lookups themselves stay fast. And results never get refreshed, which is a second problem."]);
// ---- databases ----
add("innerjoin","db",1,`SELECT c.id, c.name, COUNT(o.id)
FROM customers c
JOIN orders o ON o.customer_id = c.id
GROUP BY c.id, c.name`,"The boss asks for the orders of every customer. Who is missing from this list?",["Customers without any orders","Customers with more than one order","Customers with the same name as another","Nobody is missing"],["A <b>JOIN</b> puts together rows that fit each other. What about a row with no partner?"],["No partner, no row. With <code>LEFT JOIN</code> they appear with 0.","Reports often leave out exactly the rows that somebody should look at. Always ask: what happens to those with nothing?"]);
add("unique","db",1,`if emailTaken(email) {
	return ErrTaken
}
insertUser(email)`,"Two sign-ups with the same email arrive at the same moment. What makes sure that only one succeeds?",["A unique index on the email column","Calling emailTaken a second time before the insert","Showing the error in the form more quickly","Turning the email into small letters first"],["Ask whether the email is taken. If not, store it."],["Both can ask before either has stored anything. The database is the only place that sees both.","With a unique index, the second insert fails, and you turn that failure into “already taken”."]);
add("leftmost","db",1,`CREATE INDEX people_place ON people (country, city)`,"Which search gets the least help from this index?",["WHERE city = 'Lyon'","WHERE country = 'France'","WHERE country = 'France' AND city = 'Lyon'","WHERE country = 'France' ORDER BY city"],["The index is sorted by country first, and by city within each country. Think of a phone book."],["In a phone book sorted by surname, you cannot quickly find everybody called Anna.","So put the column that is always given first."]);
add("nulls","db",1,`SELECT name FROM staff WHERE manager = NULL`,"The boss has no manager: the field is NULL. What does this return?",["Nothing at all","The boss","Everybody except the boss","An error"],["<b>NULL</b> means “unknown”. Is unknown equal to unknown?"],["A comparison with NULL is never true. Write <code>IS NULL</code>.","The same trap: <code>manager &lt;&gt; 5</code> silently leaves out the boss as well."]);
add("lag","db",1,"","Writes go to the main database, reads to a copy. You save your new address, the page reloads, and the old one is shown. Why?",["The copy had not received the change yet","The change was not saved","The copy refuses changes from the main database","The browser sent the old address again"],["Which of the two did the page read from, and how does that one learn about changes?"],["The delay is usually well under a second, but the page reloads at once.","Fix: for a short while after a change, let that user read from the main database."]);
// ---- speed ----
add("nested","perf",1,`for _, a := range left {
	for _, b := range right {
		if a.ID == b.ID { match(a, b) }
	}
}`,"With 1,000 items in each list it takes 1 second. Both lists grow to 10,000. How long now?",["About 100 seconds","About 10 seconds","About 20 seconds","About 2 seconds"],["For each item on the left, go through everything on the right."],["10 times on the left and 10 times on the right make 100 times the work.","Put one list into a map first. Then it is 10 times the work, not 100."]);
add("cores","perf",1,"","A calculation needs 8 seconds of pure processor time. It splits up perfectly, and the machine has 8 processors. How long does it take with 100 goroutines?",["About 1 second","About 0.08 seconds","About 8 seconds","About 12 seconds"],["Goroutines are cheap, but they still need a processor to run on."],["Only 8 can calculate at the same time. The other 92 wait.","More goroutines than processors do help when they mostly <i>wait</i>, for a network or a disk."]);
add("parallel","perf",1,`user := loadUser(id)       // 200 ms
ads := loadAds()           // 200 ms
news := loadNews()         // 200 ms
show(user, ads, news)`,"None of the three needs the others. How fast can this get without making any of them faster?",["About 200 ms","About 600 ms","About 300 ms","About 67 ms"],["They run one after the other. Do they have to?"],["Start all three together, and you wait only for the slowest.","If the ads needed the user first, it would be 400 ms. So look for who depends on whom."]);
add("topk","perf",1,"","You want the 10 highest of 100 million scores, which arrive as a stream. What needs the least memory?",["Keep only the best 10 so far, and compare each new one","Store them all, sort them, and take the first 10","Store them all in a map from each score to its player","Split them into 10 groups, and keep all groups"],["Do you need to remember a score that is already beaten by ten others?"],["Ten numbers are enough. A small <b>heap</b> shows the lowest of the ten straight away.","This is a favourite interview question, and Go has <code>container/heap</code>."]);
add("speeds","perf",1,"","Put these in order, fastest first: a read from an SSD, a request to a server on another continent, a read from memory.",["Memory, SSD, other continent","SSD, memory, other continent","Memory, other continent, SSD","All about the same on modern machines"],["One takes about 100 milliseconds, one about 100 microseconds, and one about 100 nanoseconds."],["Each step is about a thousand times slower than the one before.","So one unnecessary trip across the world costs more than a million reads from memory."]);
// ---- many servers ----
add("stateless","scale",1,"","Which service is the easiest to run as ten copies?",["One that keeps everything in a shared database","One that keeps shopping carts in its own memory","One that saves uploads on its own disk","One that counts visitors in a variable"],["Ask: does it matter which copy handles my next request?"],["If the copies remember nothing themselves, any of them can answer, and any of them can be replaced.","This is called <b>stateless</b>. The state has not gone, it has moved to a place built for it."]);
add("readheavy","scale",1,"","One database is overloaded, and 95% of the work is reading. What is the usual first step after adding indexes?",["Add copies for reading, or a cache","Split the data over ten databases","Move to a different kind of database","Put a queue in front of all reads"],["Reading can be done from a copy. Writing cannot."],["Copies and caches take most of that 95%, with little change to the code.","Splitting the data (sharding) helps with writes and size, but it makes everything else harder. Keep it for later."]);
add("shardday","scale",1,"","Orders are split over 12 databases by month: January in the first, and so on. What goes wrong in December?",["All new orders hit one database, and the others hardly help","Orders from January can no longer be found","The December database refuses orders from the year before","Every order has to be copied to all twelve"],["Where does today’s order go? And the next one?"],["The data is spread, but the work is not. This is called a <b>hot shard</b>.","Splitting by customer spreads the work, and keeps one customer’s orders together."]);
add("slowjob","scale",1,"","Turning an uploaded video into other formats takes 40 seconds. The browser gives up after 30. What is the usual design?",["Say “received” at once, and do the work from a queue","Raise the browser’s limit to 60 seconds","Do the work on the user’s own phone, before the upload","Split the upload into 40 parts"],["Does the user have to wait for the work, or only for the promise that it will be done?"],["Store the video, put a job on the queue, and answer. Workers do the rest, and the page asks how far it is.","It also survives a restart, because the job is still on the queue."]);
add("spof","scale",1,"","Three web servers stand behind two load balancers, with one database. Which single failure stops everything?",["The database","One of the web servers","One of the load balancers","None of them"],["For each part, ask: is there a second one that can take over?"],["It is a <b>single point of failure</b>. The usual fix is a standby copy that can take over.","Backups are something else. They protect the data, but do not keep you online."]);
// ---- checking the AI ----
add("coverage","review",1,"","The AI reports: “100% of the lines are covered by tests.” What does that tell you?",["Every line ran at least once, right or wrong","Every line gives the right result","Every possible input has been tried","The code can be released without another review"],["Can a line run during a test and still give a wrong result?"],["<b>Coverage</b> counts which lines were run. A test can run a line and never look at the result.","Low coverage is a warning. High coverage is no proof."]);
add("madeup","review",1,`name := "Anna"
fmt.Println(strings.Reverse(name))`,"The AI wrote this and says it prints “annA”. What will happen?",["It does not compile: strings has no Reverse","It prints “annA”","It prints “Anna”","It crashes when it runs"],["<code>strings</code> is part of Go’s standard library. Do you remember a Reverse in it?"],["AI tools make up functions that sound right, because other languages have them.","It costs nothing to check: let it build and run the code before you read it. In a compiled language, made-up names never get past that."]);
add("askwell","review",1,"","A test fails in a project that you have just been given. Which request to the AI is the most useful?",["“TestExpiry fails with this message. Which lines cause it, and why?”","“Fix all the bugs in this project.”","“Rewrite the cache in a cleaner way, so that all of the tests pass.”","“Is this code good? Please answer yes or no.”"],["Which answer could you check within a minute?"],["A narrow question with evidence gets an answer that you can check.","“Fix everything” and “rewrite” produce large changes that you then have to understand. In an interview, that is where the time goes."]);
add("secret","review",1,`const payKey = "sk_live_51Hx..."

func charge(card string, cents int) error { ... }`,"The AI’s code works. What must change before you commit it?",["The key must come from outside, such as the environment","The key should be split over two constants in different files","The key should be in capital letters, as constants are","Nothing, if the repository is private"],["This key allows anybody who has it to take payments."],["Everything committed stays in the history, and gets copied to laptops and tools. Private repositories leak, too.","If it was committed already, deleting the line is not enough. Replace the key."]);
add("noassert","review",1,`func TestTotal(t *testing.T) {
	items := []Item{{Price: 5, Count: 2}}
	Total(items)
}`,"When does this test fail?",["Only if Total crashes","If Total returns anything but 10","If Total returns 0","Always, because no result is given"],["It makes a list with one item and calls the function. What does it do with the answer?"],["The result is thrown away, so any number is fine.","Missing: <code>if got := Total(items); got != 10 { t.Errorf(...) }</code>. A quick check of any test: break the code on purpose, and see whether it turns red."]);
// ---- real situations: concurrency ----
add("lockio","conc",2,`func (s *Shop) Rate(cur string) float64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	if r, ok := s.rates[cur]; ok {
		return r
	}
	r := askBank(cur)        // 1 to 5 seconds
	s.rates[cur] = r
	return r
}`,"The first person of the day asks for a rare currency. What do all the others notice?",["Everybody waits, also for rates that are already known","Nothing, only the person who asked for it has to wait","They get the rare rate instead of their own","Their requests fail with an error"],["A table of rates, protected by one lock. Unknown rates are fetched from the bank."],["The lock is held during the slow call, and everybody needs that lock.","Rule of thumb: never wait for a network while holding a lock. Look, unlock, fetch, lock, store."]);
add("leakmap","conc",2,`func (s *Stats) All() map[string]int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.counts
}`,"Every method of Stats takes the lock. Still, the race detector complains about callers of All. Why?",["Callers read the shared map after the lock is released","Lock and Unlock are written in the wrong order in this method","The map is copied while others write to it","Two callers may not take the same lock"],["Lock, hand back the map, unlock. Is a map a copy, or a pointer to the original?"],["A map is a reference. The caller holds the original, without the lock, while others write to it.","Fix: return a copy, <code>maps.Clone(s.counts)</code>. Look out for anything that hands out its insides."]);
add("overlap","conc",2,`for range time.Tick(time.Minute) {
	go syncOrders()      // usually 20 seconds
}`,"On a busy day syncOrders takes 90 seconds. What happens?",["Two run at once and work on the same orders","The next one waits until the first is done","The first one is stopped after a minute","One minute is skipped, and nothing else changes"],["Every minute, start the job in the background."],["<code>go</code> does not wait for the last one. They overlap, slow each other down, and pile up.","Without <code>go</code>, the loop would wait, and skip the ticks it missed. With several servers, you need a lock that they share."]);
add("closefive","conc",2,`for i := 0; i < 5; i++ {
	go func() {
		for job := range jobs {
			results <- work(job)
		}
		close(results)
	}()
}`,"What happens when the jobs run out?",["The program crashes, as only the first close is allowed","All five finish quietly","Results are delivered five times","The last worker waits forever for one more job to come"],["Five workers take jobs and send results. When there are no more jobs, each one closes the results."],["A channel can be closed only once. And a worker that is still busy would send on a closed channel, which also crashes.","Fix: a WaitGroup for the workers, and one task that waits for all of them and then closes."]);
add("busywait","conc",2,`for {
	select {
	case m := <-messages:
		handle(m)
	default:
	}
}`,"It works, but the laptop gets hot, even without any messages. Why?",["default makes the loop spin without ever waiting","handle keeps running long after the last message came","messages is read by two tasks at once","select copies the channel in every round"],["<code>select</code> waits for one of its cases. <code>default</code> means: if nothing is ready, do this instead."],["With <code>default</code> it never waits, so it goes round millions of times a second.","Remove <code>default</code>. Then it sleeps until a message arrives."]);
// ---- real situations: failures ----
add("innerlimit","fail",2,"","The website gives up on a request after 5 seconds. Behind it, your service waits up to 10 seconds for the search service. What is the result when search is slow?",["Your service keeps working for users who have already gone","Users wait 10 seconds and then get their result","Search is stopped after 5 seconds, together with the website","The website asks again until it works"],["Compare the two limits, from the user’s side."],["For up to 5 more seconds, memory and connections are spent on nobody. Under load, that is what brings a service down.","Inner limits should be shorter than outer ones. Passing on the request’s context does this for you."]);
add("batchhalf","fail",2,`func sendAll(users []User) error {
	for _, u := range users {
		if err := send(u); err != nil {
			return err
		}
	}
	return nil
}`,"It fails at user 500 of 1,000, and is started again from the beginning. What happens?",["499 people get the message twice","500 people never get the message","Everybody gets it exactly once","It fails at once, because it has already run"],["Send to one after the other, and stop at the first error."],["It does not remember how far it got.","Fix: record each user who has been served, and skip those. And carry on after a single failure, because one bad address should not stop 500 others."]);
add("optional","fail",2,"","The product page also shows “you may like”. That service is down, and each page now takes 3 seconds and then shows an error. What is the best change?",["Show the page without that part, after a short limit","Wait longer, so that the service has time to come back","Show the error at once and save the 3 seconds","Try the service five times before giving up"],["What did the customer come for?"],["The product and the button to buy it are what counts. The rest may be missing.","A <b>circuit breaker</b> goes one step further: after several failures, stop asking for a while."]);
add("unsure","fail",2,`if err := tx.Commit(); err != nil {
	return err        // "connection lost"
}`,"The connection broke during Commit. Has the order been saved?",["Nobody can tell from here; it may or may not be","No, an error means that nothing was saved","Yes, Commit is only called at the very end","Half of it, up to where the connection broke"],["Two things travel: your request to the database, and its answer back to you. Which of them was lost?"],["The honest answer is “unknown”. Trying again without thinking may create a second order.","Give each order its own id before saving. Then a second try finds the first one, or is refused."]);
add("halffile","fail",2,`os.WriteFile("settings.json", data, 0o644)`,"Now and then, after a power cut, the program does not start because settings.json is empty. What is the usual fix?",["Write a new file next to it, then rename it over the old one","Write the file twice, so that the second copy repairs the first","Read the file again right after writing, to check it","Make the file read-only after each change"],["The old content is thrown away first, and the new content is written after that."],["Between the two, the file is empty. A rename is one step: you have either the old file or the new one.","For full safety, also call <code>Sync</code> on the new file before the rename."]);
// ---- real situations: caching ----
add("allatonce","cache",2,"","Every night at 0:00 a job loads 100,000 products into the cache, each for exactly one hour. What happens at 1:00?",["All expire together, and the database gets the full rush","The cache renews them all by itself, one after the other","Nothing, since few people are awake then","The job runs again and fills the cache"],["They were all stored at the same moment, for the same time."],["Then every request misses at once.","Fix: add a random few minutes to each lifetime, so that they expire a few at a time."]);
add("coldstart","cache",2,"","Each server caches in its own memory. You restart all ten servers at once for a new version, and the database collapses. Why?",["All caches are empty, so every request goes to the database","The new version asks the database many more questions than before","Ten servers open their files at the same time","The database restarts together with the servers"],["What is in a program’s memory just after it starts?"],["The database never sees the full load on normal days, so nobody noticed that it cannot carry it.","Restart them one at a time. A cache that you cannot live without is no longer just a speed-up."]);
add("hotkey","cache",2,"","The cache is split over 10 machines by key. A star’s profile gets 40% of all requests, and one machine is overloaded. What helps?",["Let each web server keep that profile for a few seconds","Add ten more cache machines","Give the profile a longer lifetime in the cache than others","Move the profile to a different machine"],["One key lives on one machine. How many machines can answer for it?"],["With more machines, the key still lives on only one of them. Copies close to the readers take the load off.","A few seconds are enough. 100 web servers asking every 5 seconds make 20 requests a second."]);
add("hashname","cache",2,"","Browsers may keep app.js for a year. You release a fix, and many users still have the bug. What is the usual way?",["Put a new name on each version, such as app.3f9a.js","Ask users to empty their browser’s cache","Make browsers keep the file for one hour only","Delete app.js from the server for a day"],["You cannot reach into the browser’s cache. But you decide which address the page asks for."],["The page itself is not kept for long, and it points to the new name. The old copy just stops being used.","So you can have both: files kept for a year, and updates straight away."]);
add("timekey","cache",2,`key := fmt.Sprintf("report:%s:%d", dept, time.Now().UnixNano())
if r, ok := cache.Get(key); ok {
	return r
}
r := build(dept)
cache.Set(key, r)
return r`,"The cache was added last week, and nothing got faster. Why?",["The key is different on every call, so nothing is ever found","The report is too big for the cache","The report is built before the cache is asked","The report is stored under the department, but looked up by date"],["The key is the label under which the report is stored. What goes into it?"],["With the time in it, each label is used exactly once. The cache only fills up.","Always look at the hit rate after adding a cache. Here it is 0%."]);
add("oldrights","cache",2,"","To save time, “is this user an admin?” is cached for an hour. An admin is fired and loses the role in the database. What do you say about this design?",["The person stays admin for up to an hour, so clear it on change","It is fine, because an hour is short","It is fine, because the database is always right","It is fine, because a fired person has no reason to log in again"],["What does an old answer cost here?"],["A stale price is annoying. A stale permission is a security hole.","Delete the entry when a role changes, keep the lifetime short, and check the database for dangerous actions."]);
add("sharedptr","cache",2,`u := cache.Get(id)          // *User, shared by everybody
u.Name = strings.ToUpper(u.Name)
render(w, u)`,"One page shows names in capitals. Soon they are in capitals on all pages. Why?",["The page changes the cached user itself, not a copy","ToUpper changes the name in the database, for every page","The cache stores only capital letters","render writes the user back into the cache"],["The cache gives you a pointer: the address of the one and only user object."],["Everybody shares that object. It is also a race, when two pages do this at once.","Copy first: <code>v := *u</code>, then change <code>v</code>. Or let the cache hand out values, not pointers."]);
add("workset","cache",2,"","There are 50 million users, with 2 KB each. On a given day, 5% are active. How much memory does a cache for the active ones need?",["About 5 GB","About 100 GB","About 500 MB","About 50 GB"],["First the active users, then times 2 KB."],["5% of 50 million is 2.5 million, and times 2 KB that is 5 GB.","You size a cache by what is <i>in use</i>, not by everything there is. Here one machine is enough."]);
// ---- real situations: databases ----
add("lowerindex","db",2,`-- there is an index on email
SELECT * FROM users WHERE lower(email) = 'anna@x.com'`,"The query is slow, in spite of the index. Why?",["The index holds email, not lower(email)","The index is only used when sorting","Text columns cannot have a useful index","The star makes the database read every row"],["The database sorted the emails as they are. You ask about a changed version of them."],["It would have to work out lower() for every row. Create an index on <code>lower(email)</code>.","In general: a function around the column switches the plain index off."]);
add("bigdelete","db",2,`DELETE FROM events WHERE created_at < '2024-01-01'
-- 100 million rows`,"You run this at noon on the live database. What is the risk?",["One huge transaction that slows everything for a long time","New events are deleted together with the old ones","The table is locked for good and must be made again","The delete stops after a million rows without a message"],["All or nothing: the database has to be able to undo 100 million changes."],["Delete in small portions, say 10,000 at a time, with short pauses.","If you know from the start that old data will go, split the table by month. Then dropping a month is instant."]);
add("rename","db",2,"","You want to rename a column from name to full_name. New code is rolled out server by server, over 10 minutes. What is the safe way?",["Add the new column, write both, copy, switch, drop the old","Rename it just before the rollout begins","Rename it right after the last server is done","Rename it halfway through, so that both sides suffer less"],["For 10 minutes, old and new code run at the same time, on the same database."],["Whenever you rename, one of the two versions asks for a column that is not there.","The rule: a change to the database must work with the old <i>and</i> the new code. It takes several small steps."]);
add("skiplocked","db",2,`SELECT id FROM jobs WHERE status = 'new' LIMIT 1
-- then
UPDATE jobs SET status = 'busy' WHERE id = $1`,"Five workers use this to pick jobs. Some jobs are done twice. What fixes it?",["Select with FOR UPDATE SKIP LOCKED, in one transaction","Sort the jobs by age before picking one","Let every worker wait for a random time before it starts","Set the status to 'done' and not to 'busy'"],["Find a new job, then mark it as taken."],["Two workers can find the same job before either marks it.","<code>FOR UPDATE</code> locks the row, and <code>SKIP LOCKED</code> makes the others take the next one. This gives you a decent small queue in PostgreSQL."]);
add("float","db",2,`price := 0.1
total := price + 0.2
fmt.Println(total == 0.3, total)`,"This is why shops do not store prices as floats. What does it print?",["false 0.30000000000000004","true 0.3","false 0.29","true 0.30000000000000004"],["A float stores numbers in halves, quarters, eighths and so on."],["0.1 cannot be written exactly that way, just as 1/3 cannot be written exactly in decimals.","Store whole cents as an integer, or use the database’s DECIMAL type."]);
add("count500","db",2,`SELECT COUNT(*) FROM views WHERE video_id = $1`,"A popular video has 500 million views, and its page shows the number. The query takes a minute. What is the usual design?",["Keep a running total, and add to it in small batches","Run the query in parts, with several connections at once","Add an index on video_id","Show the number only to logged-in users"],["Must you count everything again each time somebody looks?"],["A total next to the video is one read. Updating it in batches avoids a rush on that single row.","An index on video_id finds the rows, but there are still 500 million to count. And nobody minds if the number is a minute old."]);
// ---- real situations: speed ----
add("sendall","perf",2,`func products(w http.ResponseWriter, r *http.Request) {
	list := loadAll()              // 100,000 products
	json.NewEncoder(w).Encode(list)
}`,"The phone app takes 20 seconds to open. The app shows 20 products. What do you change first?",["Send one page of 20, and more on request","Compress the answer before sending it","Load the products with 10 goroutines","Give the phone app a better progress bar"],["How much of what is sent will be looked at?"],["Reading, packing, sending and unpacking 99,980 products that nobody sees is all waste.","Compressing makes the waste smaller. Doing less beats doing it faster."]);
add("regex","perf",2,`func isCode(s string) bool {
	re := regexp.MustCompile("^[A-Z]{3}-[0-9]{4}$")
	return re.MatchString(s)
}`,"It is called for each of 5 million rows, and it is slow. What do you change?",["Prepare the pattern once, outside the function","Use a longer pattern that is more exact","Call the function from many goroutines at the same time","Check the length of the pattern first"],["<code>MustCompile</code> turns the pattern into a small machine. <code>MatchString</code> then uses it."],["Building the machine costs far more than using it, and it is built 5 million times.","Move it to a package variable. In general: find the work in a loop that gives the same result every round."]);
add("batchins","perf",2,`for _, r := range rows {     // 10,000 rows
	db.Exec("INSERT INTO log VALUES ($1, $2)", r.At, r.Text)   // 1 ms
}`,"It takes 10 seconds. The database is hardly busy. What helps most?",["Insert many rows with each statement","Move to a machine with more processors","Add an index to the log table","Sort the rows before inserting them"],["10,000 times: send one row, and wait for the answer."],["Nearly all of the time is spent waiting for the trip. With 1,000 rows per statement, there are 10 trips.","The same idea works everywhere: files, queues, other services. An index would make inserting slower."]);
add("little","perf",2,"","200 requests arrive per second, and each takes half a second. How many are being handled at any moment?",["About 100","About 400","About 200","About 50"],["In half a second, how many new ones come in?"],["Arrivals per second times the time each one stays: 200 × 0.5. This is called Little’s law.","It tells you how many connections or workers you need. If each request suddenly takes 5 seconds, you need 1,000."]);
add("storage","perf",2,"","Users upload 10 million photos a day, about 2 MB each. How much storage does one year need?",["About 7 PB","About 700 TB","About 70 TB","About 70 PB"],["First per day, in TB. Then times 365. 1 PB is 1,000 TB."],["10 million × 2 MB is 20 TB a day. Times 365 is 7,300 TB, or 7.3 PB, before any copies.","In interviews, being right to the nearest zero is enough. The point is to notice that this does not fit into one database."]);
add("cdn","perf",2,"","A page has 5 MB of pictures and is opened 1,000 times a second. That is 40 gigabits a second. What is the usual answer?",["Let a CDN deliver the pictures, close to the users","Keep the pictures in the database, next to the text","Send the pictures one after the other","Add more memory to the web servers"],["A <b>CDN</b> is a network of servers around the world that keep copies of your files."],["The pictures are the same for everybody and rarely change, which is perfect for copies.","Your own servers then only send the page. Smaller pictures help as well, so do both."]);
add("amdahl","perf",2,"","A job takes 10 seconds: 8 for calculating, and 2 for reading a file. You make the calculation 4 times faster. How long does the job take now?",["4 seconds","2.5 seconds","2 seconds","6 seconds"],["Only the 8 seconds get faster. The reading stays."],["8 / 4 + 2 = 4. Even with an endlessly fast calculation, 2 seconds would remain.","So measure first, and then work on the biggest part. After this change, reading is half of the time."]);
add("twosorted","perf",2,"","Two lists of a million ids are each already sorted. You want the ids that are in both, using almost no extra memory. What is the best way?",["Walk through both together, always moving the smaller one on","Compare each id with every id of the other list","Join the two lists, sort the result, and then look for pairs in it","Put both lists into maps and compare the maps"],["Think of two decks of sorted cards, face up."],["If one id is smaller, it cannot be in the rest of the other list, so skip it. That is 2 million steps at most.","Comparing each with each is a million times a million. Maps are fast as well, but need memory for everything."]);
add("average","perf",2,"","The average answer takes 80 ms, but customers complain that the shop is slow. Where do you look first?",["At the slowest 1% of answers, and who gets them","At the average over a longer time","At the average again, but over a much longer time","At the customers’ computers"],["If 99 answers take 30 ms and one takes 5 seconds, what is the average?"],["About 80 ms. The average hides the one person who waited.","It is often the best customers who suffer: long histories and full carts mean more data."]);
// ---- real situations: many servers ----
add("modulo","scale",2,`server := hash(key) % 4      // four cache servers`,"You add a fifth server and change 4 to 5. What happens?",["About 80% of the keys now belong to another server","About 20% of the keys move to the new server","Nothing moves, and new keys go to the new server","All keys move to the new server"],["Take a hash of 10. 10 % 4 is 2, and 10 % 5 is 0."],["Only keys with the same remainder for both stay, and that is one in five. For a cache, it means nearly empty.","<b>Consistent hashing</b> moves only about 1 in 5, the share that the new server should get."]);
add("clocks","scale",2,"","Chat messages are sorted by the clock of the server that received them. Sometimes an answer appears above its question. Why?",["The servers’ clocks differ by a little","The answer is shorter, so it is saved first","Sorting by time is only exact to the day","The question was edited after it was sent"],["Two servers, two clocks. Which one is right?"],["Clocks drift, often by some milliseconds and at times by more. Two quick messages can swap places.","Let one place give out the order: a counter for each chat, for example in its database row."]);
add("dupids","scale",2,"","You split one database into three. Each still numbers its own orders: 1, 2, 3 ... What breaks?",["Three different orders have the number 1","Orders get numbers in the wrong language","Only the first database can take new orders","The numbers run out three times as fast"],["The counter used to be one. Now there are three."],["Links, invoices and support calls now mean three orders.","Use random ids (UUID), or put the number of the database into the id. Decide this before you split."]);
add("formats","scale",2,"","Service A puts messages on a queue, and service B reads them. You rename a field in the message. In which order do you release?",["First B, which accepts both names, and then A","First A, so that B gets the new messages early","Both at exactly the same second","The order does not matter with a queue"],["Old messages are still waiting in the queue, and the servers change one by one."],["The reader must understand the new form before anybody writes it, and the old form until the queue has been emptied.","“The same second” does not exist when there are many servers."]);
add("health","scale",2,`http.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
	w.Write([]byte("ok"))
})`,"One of ten servers has a full disk, and every order that it gets fails. What do customers see?",["About 1 in 10 orders fails, and it goes on","All orders fail until the disk is emptied","Nothing, the load balancer leaves that server out","The first order fails, and then the server is replaced"],["The load balancer asks /health to decide whether a server is fine."],["The answer is “ok”, whatever state the server is in. So it keeps getting its share.","Check what the server itself needs, such as its disk. Be careful with shared things: if every server fails its check because the one database is slow, all of them are taken out at once."]);
add("spike","scale",2,"","Tickets go on sale at 10:00, and traffic rises to 50 times normal within seconds. New servers start automatically, which takes 3 minutes. What do you plan?",["Start the servers before 10:00, and let people queue","Nothing, automatic scaling takes care of it","Make the servers restart faster when they crash","Sell the tickets without a fixed starting time on the page"],["Three minutes is short for a normal day. And for this one?"],["The rush is over, or everything is down, before the new servers are ready. But you know when it comes, so get ready early.","A waiting room protects the part that you cannot multiply: the database with the seats."]);
add("peak","scale",2,"","The site gets 86.4 million requests a day. At the busiest time there are 5 times as many as on average. What must it handle?",["About 5,000 a second","About 1,000 a second","About 50,000 a second","About 500 a second"],["A day has 86,400 seconds."],["86.4 million / 86,400 = 1,000 on average, and times 5 is 5,000.","Handy to remember: 1 million a day is about 12 a second. And always ask about the peak, because the average never broke anything."]);
add("localdisk","scale",2,`os.WriteFile("/uploads/"+name, data, 0o644)`,"The service now runs on three servers. Users report that their pictures are there sometimes, and sometimes not. Why?",["Each picture is on one server, and the others do not have it","The disk is full on one server, so it drops the pictures it gets","Pictures are deleted when a new server starts","The servers overwrite each other’s pictures"],["The file goes to the disk of the server that got the upload. Who gets the next request?"],["Two times out of three, another server is asked.","Put files in shared storage, such as S3. The servers then keep nothing themselves."]);
add("faraway","scale",2,"","The server is in Virginia, and a trip from Sydney and back takes 200 ms. The page makes 10 small calls, one after the other. What helps users in Sydney the most?",["Get everything in one call, so there is one trip","Make each of the 10 calls twice as fast on the server","Compress the 10 answers","Put a faster database behind the server"],["Where do the 2 seconds go: into the work or into the way?"],["Ten trips are 2 seconds, whatever the server does. One trip is 0.2.","The next step would be servers or copies closer by. Nobody beats the speed of light, so make fewer trips."]);
// ---- real situations: checking the AI ----
add("boundary","review",2,`- if total >= 100 {
+ if total > 100 {
      shipping = 0
  }`,"The AI calls this change “only tidying up”. What is different?",["An order of exactly 100 now pays for shipping","Orders under 100 now get free shipping","Orders of 101 now pay for shipping","Nothing, both mean the same"],["Read it aloud: “at least 100” and “more than 100”."],["Only one amount is affected, and it is the one in your advertisement: “free from 100”.","For each changed comparison, try the value right on the edge. If a test covers the edge, you do not have to notice it yourself."]);
add("hugediff","review",2,"","You asked for a fix to one wrong date. The AI changed 40 files. All tests pass. What do you do?",["Ask for the smallest change that fixes the date","Accept it, since the tests pass","Read all 40 files, however long it takes","Accept it now, and look again if something breaks"],["What did you ask for, and what did you get?"],["You cannot vouch for changes that you did not ask for and have not understood. A small fix can be checked in a minute.","If the rest is useful, it can come as a change of its own."]);
add("flaky","review",2,"","A test fails about once in ten runs. The AI’s fix: run it up to three times, and count one success as a pass. What do you say?",["Find out why it varies first; it may be a real bug","Good, that brings the failures down to about 1 in 1,000","Good, but five times would be safer","Delete the test, as it is of no use"],["Same code, same test, different result. What could differ between runs?"],["Usually it is timing, order or shared data, and real users meet the same thing.","Run it many times with <code>-race</code>. Repeating it hides the one signal that you have."]);
add("mocked","review",2,`fake := &FakeDB{user: User{Name: "Anna"}}
svc := New(fake)
got, err := svc.Name(ctx, 7)
// passes: err == nil, got == "Anna"`,"In production, every call fails because of a typo in the SQL. Why did the test not see it?",["The fake never runs any SQL","The test uses the wrong user id","The test looks only at the name, and not at the error","The fake database has a different password"],["The test swaps the real database for a stand-in that always answers “Anna”."],["It tests the code around the database, and not the question that is sent to it.","Fakes are fine for logic. For queries, add at least one test against a real database."]);
add("logonly","review",2,`user, err := find(id)      // an empty User if not found
if err != nil {
	log.Println("could not find user:", err)
}
sendInvoice(user.Email, total)`,"The AI added this “error handling”. The user is not found. What happens next?",["It logs the problem and then tries to invoice nobody","It logs the problem, and leaves the function without an invoice","It tries to find the user again","It sends the invoice to the last user"],["Something is written to the log. Does the function end?"],["Without a <code>return</code>, it goes on with an empty user. If <code>find</code> returned a nil pointer, it would crash instead.","Logging is not handling. After each <code>if err != nil</code>, look for what stops or repairs the flow."]);
add("firststep","review",2,"","The interview begins. You get a project with 6 files, one failing test and an AI assistant. What is the best first step?",["Run the test, and read what it expects and what it got","Ask the AI to fix the failing test, and then read what it did","Read all 6 files from top to bottom","Ask the AI to write more tests"],["You have an hour, and somebody is watching how you work."],["The failing test tells you where to look and when you are done. Say your guess aloud before you ask the AI.","If the AI fixes it first, you have a change that you cannot judge, and the interviewer has learned nothing about you."]);
add("bigo","review",2,`func hasTwins(ids []int) bool {
	slices.Sort(ids)
	for i := 1; i < len(ids); i++ {
		if ids[i] == ids[i-1] { return true }
	}
	return false
}`,"The AI says: “This takes one pass, so the work grows in line with the list. It has no side effects.” What is right?",["Neither: sorting costs more, and the caller’s list is changed","The first part is right, the second is wrong","The first part is wrong, the second is right","Both parts are right, as sorting is done in the same single pass"],["Sort the list, then compare neighbours."],["Sorting grows a bit faster than the list, n log n. And it sorts the caller’s own list, whose order may have mattered.","A map of seen ids is one pass and changes nothing, but needs memory. That is a trade-off worth saying aloud."]);
// ---- mini codebases ----
const HUB=`<span class="file">hub.go, a chat room</span>type Client struct {
	send chan string        // room for 16 messages
}
type Hub struct {
	mu      sync.Mutex
	clients map[*Client]bool
}

func (h *Hub) Broadcast(msg string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		c.send <- msg
	}
}

func (h *Hub) Leave(c *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.clients, c)
	close(c.send)
}

func (c *Client) writeLoop(conn Conn) {
	for msg := range c.send {
		conn.Write(msg)         // to the person's phone
	}
}`,HUBP=["Each person in the room has a small mailbox (<code>send</code>) and a background task that empties it onto their phone.","<code>Broadcast</code> puts a message into every mailbox. <code>Leave</code> takes a person out and closes the mailbox."];
add("hubfreeze","conc",3,HUB,"One person drives into a tunnel, and their phone stops receiving. Soon the whole room freezes. Why?",["Their mailbox fills up, and Broadcast waits with the lock held","Their phone sends errors that fill the other mailboxes","writeLoop removes everybody from the room when one Write fails","Broadcast skips everybody who comes after them"],HUBP,["After 16 messages there is no room, so <code>c.send <- msg</code> waits. It holds the lock, so nobody can send, join or leave.","Fix: never wait for one slow person. If the mailbox is full, drop the message or drop the person."]);
add("hubtwice","conc",3,HUB,"A lost connection and the “leave” button both call Leave, for the same person. What happens?",["The second close panics, which can crash the server","The second call does nothing","The second call waits forever","Another person is removed by mistake"],HUBP,["<code>delete</code> does not mind if the entry is gone, but closing a closed channel panics.","Fix: <code>if h.clients[c] { delete(...); close(...) }</code>. Cleaning up should always be safe to do twice."]);
add("hubservers","scale",3,HUB,"You run this on two servers. Anna and Bo are in the same room but cannot see each other’s messages. Why, and what is the usual fix?",["Each server knows only its own people; pass messages on through a shared channel such as Redis pub/sub","The mailboxes are too small for two servers; make them bigger, and send each message twice","The lock works on one server only; use a lock in the database that both servers have to take","The phones connect to both servers; let the load balancer send all people to the first server"],HUBP,["<code>clients</code> lives in the memory of one program. The other server has a different list.","With pub/sub, each server hears every message and gives it to its own people."]);
add("hubdrop","review",3,[`<span class="file">The AI’s fix for a freezing room</span>  for c := range h.clients {
-     c.send <- msg
+     select {
+     case c.send <- msg:
+     default:
+     }
  }`,HUB],"The room no longer freezes. What does this fix cost, and what should you say aloud?",["Slow phones silently miss messages","Fast phones get their messages later","Messages now arrive in the wrong order","The lock is now held for longer"],[...HUBP,"<code>select</code> with <code>default</code> means: put it in if there is room, otherwise carry on."],["Nobody waits any more, but a message that does not fit is gone, and nobody is told.","That may be fine for “Anna is typing”, but not for the chat itself. There, let the phone ask for what it missed when it is back."]);
add("hubfan","scale",3,HUB,"One room has 10,000 people, and each writes one message every 10 seconds. How many messages go out to phones per second?",["10 million","1,000","100,000","1 million"],HUBP,["1,000 messages come in each second, and each goes to 10,000 people.","The work grows with the square of the room. This is why big rooms slow down writers, or show only some of the messages."]);
const AUTH=`<span class="file">login.go</span>func (a *Auth) Login(w http.ResponseWriter, r *http.Request) {
	email, pass := r.FormValue("email"), r.FormValue("password")
	u, err := a.findUser(r.Context(), email)
	if err != nil {
		http.Error(w, "login failed", 401)
		return
	}
	if u.Password != pass {
		log.Printf("bad login: %s / %s", email, pass)
		http.Error(w, "login failed", 401)
		return
	}
	token := strconv.Itoa(rand.Intn(1_000_000))
	a.cache.Set("session:"+token, u.ID, 24*time.Hour)   // Redis, no disk copy
	http.SetCookie(w, &http.Cookie{Name: "session", Value: token})
}`,AUTHP=["Find the user by email and compare the password.","If it fits, make up a random number (the <b>token</b>), remember for 24 hours whom it belongs to, and give it to the browser as a cookie. Whoever shows the token is logged in as that user."];
add("plainpw","review",3,AUTH,"Look at how the password is compared. What does it tell you about the database?",["Passwords are stored readable, so a thief gets them all","Passwords are stored twice, once for each comparison","Passwords are checked by the database itself, not by the code","Passwords are limited to a certain length"],AUTHP,["If the typed password equals the stored one, the stored one is the password itself. People use the same one elsewhere, so a leak hurts far beyond your site.","Store a slow hash, with bcrypt or argon2, and compare with the library’s own function."]);
add("guesstoken","review",3,AUTH,"100,000 people are logged in. An attacker tries random session numbers. How many tries until they are in somebody’s account?",["About 10","About 1,000","About 100,000","About 1 million"],AUTHP,["There are only a million possible numbers, and 100,000 of them are valid. One guess in ten hits.","A token needs at least 128 random bits from <code>crypto/rand</code>. Then guessing is hopeless."]);
add("ban","cache",3,AUTH,"A user is banned: the user’s row in the database is marked. What does the user notice?",["Nothing for up to 24 hours, as the session is still valid","They are logged out on the next click, wherever they are now","They can read, but no longer write","They must type the password again"],[...AUTHP,"Later requests only look up the token in the cache."],["The session is a cached “this person may come in”. Nobody asks the database again.","When you ban somebody, delete their sessions too. For that, you need to be able to find them by user."]);
add("redisgone","cache",3,AUTH,"The Redis server is restarted. What happens to the users?",["Everybody has to log in again","Nothing, sessions are loaded from the database","Only new logins fail for a moment","Everybody can log in without a password"],[...AUTHP,"Note the comment next to <code>Set</code>."],["The cache is the only place where sessions are kept. So it is not really a cache, but the main store.","That can be a fair choice, but it should be a choice. Otherwise let Redis save to disk, or keep the sessions in the database as well."]);
add("logpw","review",3,AUTH,"Support staff can read the server’s log. What can they find there?",["Mistyped passwords, which are often almost right","Nothing personal, only the number of failed logins","The passwords of all users who logged in today","The session numbers of all users"],AUTHP,["The line for failed logins writes down the email and the typed password. One wrong letter, or the password of another site: easy to guess from there.","Never log secrets. Look at every log line that an AI adds, because they are made to be helpful."]);
const WEATHER=`<span class="file">weather.go</span>type Weather struct {
	mu   sync.Mutex
	last map[string]Report
}

func (w *Weather) Get(city string) (Report, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if r, ok := w.last[city]; ok && time.Since(r.At) < 10*time.Minute {
		return r, nil
	}
	r, err := fetch(city)        // another company, about 1 second
	if err != nil {
		return Report{}, err
	}
	r.At = time.Now()
	w.last[city] = r
	return r, nil
}`,WP=["Keeps the last report for each city. If it is younger than 10 minutes, it is used.","Otherwise a new one is bought from another company, which takes about a second."];
add("wlock","conc",3,WEATHER,"The report for Paris has just expired. At the same moment people ask for Rome, which is fresh. What happens to them?",["They wait until Paris has been fetched","They get their answer at once","They get the report for Paris","They cause a second fetch, this time for Rome"],WP,["There is a single lock for all cities, and it is held during the fetch.","Fix: hold the lock only to look and to store. To avoid fetching Paris twice, add <code>singleflight</code> per city."]);
add("wstale","fail",3,WEATHER,"The weather company goes down for an hour, just after Paris was fetched. What do people asking for Paris see, and what would be better?",["Errors after 10 minutes; better: the old report, with its time","Old reports for the full hour; better: an honest error","Empty reports with zero degrees; better: an error message","Errors from the first second; better: trying five times"],WP,["For the first 10 minutes, the stored reports still count as fresh. After that, each request fails, although an 11-minute-old report is lying right there.","Weather from an hour ago beats no weather. For a bank balance, you would decide differently."]);
add("wkey","cache",3,WEATHER,"Users type the city themselves: “Paris”, “paris”, “ PARIS”. What is the effect?",["Each spelling is fetched and stored separately","Only the first spelling finds a report","All of them share one report","The last spelling overwrites the reports of the others"],WP,["For a map, these are three different labels. You pay three times for the same weather.","Clean up the key first: trim the spaces, and use small letters. Better still, use the id of the city."]);
add("wbound","cache",3,WEATHER,"There are 500 cities, and one server runs this. How many reports are bought per hour, at most?",["3,000, however many users there are","500, one for each city","It depends on the number of users","30,000, if every city is popular"],[...WP,"How often can one city be fetched in an hour?"],["Each city at most every 10 minutes: 6 × 500. More users do not change that.","This is the nice thing about caching by time: the cost has a ceiling. Say such a number in an interview, and people listen."]);
add("wservers","scale",3,WEATHER,"You go from one server to four. What happens to the number of reports bought?",["Up to four times as many, as each server has its own","The same as before, because the list of cities is the same","A quarter, because the work is shared","It falls to zero until the servers agree"],WP,["Each server learns the weather by itself, and may show a different report for the same city.","Whether that matters depends on the price. If it does, put a shared cache such as Redis in between."]);
const IMP=`<span class="file">import.go</span>// products: sku is the primary key
func Import(ctx context.Context, db *sql.DB, file io.Reader) error {
	rows, err := csv.NewReader(file).ReadAll()
	if err != nil {
		return err
	}
	for i, row := range rows {
		price, _ := strconv.ParseFloat(row[2], 64)
		_, err := db.ExecContext(ctx,
			"INSERT INTO products (sku, name, price) VALUES ($1, $2, $3)",
			row[0], row[1], price)
		if err != nil {
			return fmt.Errorf("row %d: %w", i, err)
		}
	}
	return nil
}`,IP=["Read a table from a file. For each line, turn the third column into a price and store the product.","Stop at the first error, and say which row it was."];
add("impcomma","fail",3,IMP,"One line of the file has “12,50”, in quotes, instead of 12.50 as the price. What ends up in the database?",["The product, with a price of 0","The product, with a price of 12","Nothing, the import stops with an error","The product, with a price of 1,250"],[...IP,"<code>price, _ :=</code> throws away the second result."],["<code>ParseFloat</code> does report an error, but the underscore drops it, and the number is 0. You now sell this product for nothing.","When you read Go, stop at each <code>_</code> and ask what is being ignored."]);
add("imptwice","db",3,IMP,"It stops at row 6,000 because of a database error. You repair that row, and start the import again. What happens?",["It fails at the first row, which is already there","It carries on at row 6,000","It stores the first 6,000 rows a second time, as copies","It works, as the first try was undone"],IP,["The first rows are saved for good, and their sku is a primary key, so storing them again is refused.","Two good fixes: one transaction for the whole file, or <code>INSERT ... ON CONFLICT (sku) DO UPDATE</code>, which makes it safe to repeat."]);
add("impslow","perf",3,IMP,"Each insert takes 1 ms. The file has a million rows. How long does the import take, and what is the best fix?",["About 17 minutes; insert many rows per statement","About 1 minute; it is quick enough","About 17 minutes; read the file faster","About 3 hours; use a machine with more processors"],IP,["A million × 1 ms is 1,000 seconds. Nearly all of that is waiting for the trip to the database and back.","With 1,000 rows per statement, or PostgreSQL’s <code>COPY</code>, it takes seconds."]);
add("impmem","perf",3,IMP,"A 3 GB file is imported on a server with 2 GB of memory, and the program is killed. Which change fixes it?",["Read and store one row at a time, without ReadAll","Set rows to nil after the loop","Store the rows in a map, which needs less memory than a slice","Run the loop in several goroutines"],IP,["<code>ReadAll</code> keeps the whole file in memory before the first row is stored. <code>Read</code> gives you one row at a time.","It works well together with batches: read 1,000, store them, and forget them."]);
add("impheader","review",3,IMP,"The AI tested this with two rows that it had made up. Real files begin with the line “sku,name,price”. What happens?",["A product called “name” is stored, with a price of 0","The import stops at the first line with an error","The first line is skipped, as always with CSV","All the prices are shifted by one row"],IP,["To this code, the first line is a row like any other. The price “price” is not a number, and that error is dropped.","Test with a real file. An AI’s own sample is as tidy as its idea of the problem."]);
const LIKE=`<span class="file">likes.go</span>func (s *Service) Like(ctx context.Context, postID, userID int) error {
	_, err := s.db.ExecContext(ctx,
		"INSERT INTO likes (post_id, user_id) VALUES ($1, $2)", postID, userID)
	if err != nil {
		return err
	}
	author, err := s.authorOf(ctx, postID)
	if err != nil {
		return err
	}
	return s.mail.Send(ctx, author, "Somebody liked your post")   // 300 ms
}

func (s *Service) Count(ctx context.Context, postID int) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx,
		"SELECT COUNT(*) FROM likes WHERE post_id = $1", postID).Scan(&n)
	return n, err
}`,LP=["<code>Like</code> stores who liked which post, finds the author, and sends an email.","<code>Count</code> counts the likes of a post."];
add("doubletap","db",3,LIKE,"Somebody taps the heart twice, very quickly. The table has no rules of its own. What is the best protection?",["A unique rule on post and user together","A check in Like whether the row exists already","A pause of one second after each like","Dividing the count by two when it looks too high"],LP,["Without a rule, two rows are stored, and the count is wrong.","A check first has a gap, because both taps can pass it. The rule in the database has no gap. Then treat “already there” as success."]);
add("maildown","fail",3,LIKE,"The mail server is down. What does somebody who likes a post see?",["An error, although the like was saved","A normal heart, and the mail comes later","An error, and the like was not saved","Nothing at all, the page hangs forever"],LP,["The like is stored first. Then <code>Send</code> fails, and its error becomes the error of the whole call. So the person taps again.","The email is a side job. Put it on a queue, and answer as soon as the like is stored. That also saves 300 ms."]);
add("countbig","perf",3,LIKE,"A post has 2 million likes and is shown 1,000 times a second. The database is overloaded. What is the best fix?",["Keep the number itself, and raise it with each like","Add more columns to the likes table","Count the rows in Go code instead of in the database","Ask for the count in the background of each page"],LP,["Every view counts 2 million rows again. That is 2 billion rows a second for one post.","A stored number, or a count cached for some seconds, is a single read. If the number may be slightly old, say so."]);
add("mailflood","scale",3,LIKE,"A post goes viral, with 10,000 likes in a minute. What does the author get, and what is better?",["10,000 emails; better: one now and then with the total","One email; better: one for each like","No email, as the server is busy; better: a bigger server","10,000 emails; better: sending them more slowly"],LP,["Technically it can be made to work, but nobody wants it, and mail providers may block you as spam.","Collect them, and send “Anna and 9,999 others”. Some limits come from people, not from machines."]);
add("goctx","conc",3,[`<span class="file">The AI’s change: do not make the user wait</span>- return s.mail.Send(ctx, author, "Somebody liked your post")
+ go s.mail.Send(ctx, author, "Somebody liked your post")
+ return nil`,LIKE],"ctx is the context of the web request. Likes are quick now, but most emails never arrive. Why?",["The context ends with the request, and that cancels the email","The background task cannot see the author","The email is sent before the like is stored, and is then dropped","return nil stops all background tasks"],[...LP,"A <b>context</b> can cancel work. What happens to this one, once the web request has been answered?"],["A request’s context is cancelled as soon as the answer has been sent. That takes a millisecond, and the email needs 300. The cancelled context stops it halfway, and nobody sees the error.","<code>context.WithoutCancel(ctx)</code> helps, but a restart still loses emails. A queue is the solid answer."]);
const GAL=`<span class="file">gallery.go</span>func (g *Gallery) Thumb(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")               // from /thumb/{id}
	thumb := g.cache.Get("thumb:" + id)   // in memory
	if thumb == nil {
		photo, err := os.ReadFile("/photos/" + id)
		if err != nil {
			http.Error(w, "not found", 404)
			return
		}
		thumb = shrink(photo)              // 400 ms of processor time
		g.cache.Set("thumb:"+id, thumb)
	}
	w.Write(thumb)
}`,GP=["Shows a small version of a photo. If it is in the cache, send it.","Otherwise read the big photo from the disk, shrink it, remember the result, and send it."];
add("galrate","perf",3,GAL,"The server has 4 processors. Somebody opens a new album with 1,000 photos. How long until all the thumbnails are there, at best?",["About 100 seconds","About 400 seconds","About 25 seconds","About 0.4 seconds"],GP,["1,000 × 0.4 s is 400 seconds of work, and 4 processors share it.","More goroutines do not help, because this is calculating, not waiting. And everybody else’s pages are slow during that time."]);
add("galreplace","cache",3,GAL,"The owner replaces photo 7 with a better one, under the same id. What do visitors see?",["The old thumbnail, until the program restarts","The new thumbnail at once","A “not found” page, until somebody uploads the photo again","Half of the old and half of the new one"],GP,["The key is still “thumb:7”, and nothing removes it.","Delete the key when a photo is replaced, or put the time of the last change into the key. Then the old entry is simply never asked for again."]);
add("galherd","conc",3,GAL,"A link to a new photo is shared, and 20 people open it in the same second. How often is it shrunk?",["Up to 20 times, as nobody has stored it yet","Once, and the others get it from the cache","Twice: once to check and once to store","Never, the big photo is sent instead"],GP,["All 20 look into the cache before the first one is ready. That makes 8 seconds of processor time in place of 0.4.","<code>singleflight</code> lets one do the work while the others wait for it."]);
add("galupload","scale",3,GAL,"The first visitor always waits. Which design avoids that, and takes the work off the web servers?",["Shrink after the upload, in separate workers, and store the result","Shrink on each visitor’s phone, which downloads the big photo first","Keep the thumbnails in the cache for longer","Show the big photo first, and shrink it for the second visitor"],GP,["The upload is the one moment when you know that a thumbnail will be needed, and nobody is waiting for it yet.","The price: you also shrink photos that nobody looks at. With a slow image step and many views, that is usually worth it."]);
add("galpath","review",3,GAL,"Somebody asks for /thumb/..%2F..%2Fetc%2Fpasswd, where %2F stands for a slash. What is the danger?",["The program opens a file outside the photo folder","The program crashes, because the id is not a number","The cache is emptied by the strange key","None, as Go refuses every address with dots"],GP,["The id becomes <code>../../etc/passwd</code>, and is glued to the path. Here <code>shrink</code> would probably fail on it, but the same lines without it hand out any file.","Accept only what an id looks like, such as digits, or use <code>os.OpenInRoot</code>. Anything that a visitor types is suspicious until it is checked."]);
